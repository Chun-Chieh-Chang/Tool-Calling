#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { loadRegistry, getToolById, displayText } from "./core/registry.js";
import { subToolTokenize } from "./core/subtool-index.js";
import { summarizeRepo } from "./core/adaptability.js";
import { createJob, getJob, cancelJob, listJobs, getStats } from "./core/job-manager.js";
import { describeConfidence } from "./core/calibration.js";
import { 
  searchAllSkills, 
  installSkill, 
  isSkillCliAvailable 
} from "./core/skill-discovery.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const telemetryPromise = import("./core/telemetry.js").catch(() => null);

async function getTelemetry() {
  const mod = await telemetryPromise;
  return mod || null;
}

const server = new McpServer(
  { name: "tool-calling-mcp", version: "2.0.0" },
  { capabilities: { tools: {} } }
);

server.tool(
  "list_tools",
  "列出所有已註冊的工具（可依分類過濾）",
  { category: z.string().optional().describe("依分類過濾（可選）") },
  async (args) => {
    try {
      const tools = loadRegistry().tools;
      let filtered = tools;
      if (args.category) {
        const cat = args.category.toLowerCase().trim();
        filtered = tools.filter(
          (t) => t.category?.toLowerCase().includes(cat) || cat.includes(t.category?.toLowerCase() || "")
        );
      }
      const result = filtered.map((t) => ({
        id: t.id, name: t.name, category: t.category,
        description: displayText(t, 'description').slice(0, 200), status: t.status,
      }));
      return { content: [{ type: "text", text: JSON.stringify({ total: result.length, tools: result }, null, 2) }] };
    } catch (err) {
      return server.createToolError(`列出工具失敗: ${err.message}`);
    }
  }
);

/**
 * 依專案上下文（程式語言、安裝方式）過濾候選工具，縮小 AI Agent 搜尋噪音。
 */
export function filterToolsByContext(tools, { language, installMethod } = {}) {
  const lang = typeof language === "string" ? language.trim().toLowerCase() : "";
  const method = typeof installMethod === "string" ? installMethod.trim().toLowerCase() : "";
  if (!lang && !method) return tools;
  return tools.filter((t) => {
    if (lang && (t.language || "").toLowerCase() !== lang) return false;
    if (method && (t.install?.method || "none").toLowerCase() !== method) return false;
    return true;
  });
}

/**
 * 為集合工具選出最貼近查詢的前幾筆子功能摘要，避免回傳數百筆造成 Token 膨脹。
 */
export function pickMatchedSubTools(tool, query, limit = 3) {
  const subs = tool?.subTools;
  if (!Array.isArray(subs) || subs.length === 0) return [];
  const qTokens = new Set(subToolTokenize(query));
  if (qTokens.size === 0) {
    return subs.slice(0, limit).map((st) => ({
      name: st.name,
      description: (st.description_zh || st.description || "").slice(0, 120),
    }));
  }
  const scored = subs.map((st) => {
    const text = [st.name, st.description, st.name_zh, st.description_zh].filter(Boolean).join(" ");
    const tokens = subToolTokenize(text);
    let hits = 0;
    for (const tk of tokens) if (qTokens.has(tk)) hits++;
    return { st, hits };
  }).filter((x) => x.hits > 0);
  scored.sort((a, b) => b.hits - a.hits);
  const picked = scored.length > 0 ? scored.slice(0, limit).map((x) => x.st) : subs.slice(0, limit);
  return picked.map((st) => ({
    name: st.name,
    description: (st.description_zh || st.description || "").slice(0, 120),
  }));
}

function displayArray(tool, field) {
  if (!tool) return [];
  const zh = tool[`${field}_zh`];
  if (Array.isArray(zh) && zh.length > 0) return zh;
  return Array.isArray(tool[field]) ? tool[field] : [];
}

/**
 * 組裝高信噪比的工具摘要，直接提供 AI Agent 決策所需的正向場景與禁用邊界。
 */
export function formatToolForAgent(tool, { query = "", ...extra } = {}) {
  if (!tool) return extra;
  const subCount = Array.isArray(tool.subTools) ? tool.subTools.length : 0;
  const matchedSubTools = subCount > 0 ? pickMatchedSubTools(tool, query, 3) : undefined;
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    language: tool.language,
    installMethod: tool.install?.method || "none",
    stars: tool.stars ?? 0,
    description: (displayText(tool, "description") || "").slice(0, 300),
    useCase: (displayText(tool, "useCase") || "").slice(0, 300),
    negativeConstraints: displayArray(tool, "negativeConstraints"),
    advantages: displayArray(tool, "advantages"),
    // 授權與維護（無倉庫資料為 null）：agent 選用前判斷能否改、能否商用、是否仍有人維護
    repo: summarizeRepo(tool),
    ...(subCount > 0 ? { subToolCount: subCount, matchedSubTools } : {}),
    ...extra,
  };
}

server.tool(
  "search_tools",
  "搜尋工具（支援自然語言查詢、分類與專案上下文過濾；回傳含推薦/禁用場景供 AI Agent 精準決策）。" +
  "查詢請寫成「動作＋對象＋技術名」（例：用 Playwright 寫 Next.js 的 E2E 測試）。" +
  "採用前先讀 description／useCase 確認它做的事就是你要做的事，並核對 negativeConstraints；" +
  "decision 與 confidence 只是參考（實測判 adopt 的首選約一半不合適，判 no-match 也可能正解排第一）；calibration 欄附該信心區間的實測正確率。" +
  "集合工具（subToolCount > 0）請採用 matchedSubTools 中具名的技能，而不是整個集合。",
  {
    query: z.string().min(1).describe("搜尋查詢（例如 '我要做簡報'）"),
    category: z.string().optional().describe("依分類過濾"),
    language: z.string().optional().describe("依專案程式語言過濾（例如 'python', 'typescript'）"),
    installMethod: z.string().optional().describe("依安裝方式過濾（例如 'pip', 'npm', 'cli', 'mcp'）"),
    topK: z.number().min(1).max(50).optional().describe("回傳前 K 筆（預設 5）"),
    mode: z.enum(["auto", "lexical", "agent"]).optional().describe(
      "檢索模式：auto（預設，融合 L2 + agent-retrieval，含誠實訊號）／lexical（只用 L2 關鍵字）／agent（只用 agent-retrieval 四維度）"
    ),
    rerank: z.boolean().optional().describe(
      "是否由 MCP 內部呼叫 LLM 做語意重排（預設 false，由協作的 AI Agent 直接依回傳欄位決策，避免雙重延遲與消耗）。"
    ),
  },
  async (args) => {
    try {
      const rawTools = loadRegistry().tools;
      const tools = filterToolsByContext(rawTools, {
        language: args.language,
        installMethod: args.installMethod,
      });
      if (tools.length === 0) {
        return { content: [{ type: "text", text: JSON.stringify({
          total: 0,
          decision: "no-match",
          fallbackHint: "指定的 language / installMethod 過濾條件下無可用工具，請放寬條件重試。",
          results: [],
        }, null, 2) }] };
      }

      const telemetry = await getTelemetry();
      const telemetryStats = telemetry?.getTelemetryStats() || {};

      if (args.mode === "lexical") {
        // 純 L2 關鍵字（舊行為，供調試）
        const { search } = await import("./core/search-engine.js");
        const results = search(tools, args.query, {
          topK: args.topK || 5,
          category: args.category,
          telemetryStats,
        });
        const output = results.map((r) => formatToolForAgent(r.tool, {
          query: args.query,
          score: r.score,
          matchLevel: r.matchLevel,
        }));
        return { content: [{ type: "text", text: JSON.stringify({
          total: output.length, mode: "lexical", results: output,
        }, null, 2) }] };
      }

      if (args.mode === "agent") {
        // 純 agent-retrieval（供調試）
        const { agentRetrieve } = await import("./core/agent-retrieval.js");
        const byId = new Map(tools.map((t) => [t.id, t]));
        const r = agentRetrieve(tools, args.query, { topK: args.topK || 5 });
        const output = r.topK.map((x) => formatToolForAgent(byId.get(x.id) || x, {
          query: args.query,
          score: x.score,
          confidence: x.confidence,
          triggerHit: x.triggerHit || null,
          reasons: x.reasons,
          perDimension: x.perDimension,
        }));
        return { content: [{ type: "text", text: JSON.stringify({
          total: output.length, mode: "agent",
          decision: r.decision, fallbackHint: r.fallbackHint,
          matched: r.matched, totalCandidates: r.totalCandidates,
          results: output,
        }, null, 2) }] };
      }

      // 預設 auto：融合 L2 + agent-retrieval（預設關閉內部 LLM rerank，交由外部 AI Agent 決策）
      const { retrieveWithRerank } = await import("./core/retrieval-fusion.js");
      const r = await retrieveWithRerank(tools, args.query, {
        topK: args.topK || 5,
        category: args.category,
        telemetryStats,
        rerank: args.rerank ?? false,
      });
      const byId = new Map(tools.map((t) => [t.id, t]));
      const output = r.results.map((x) => formatToolForAgent(byId.get(x.id) || x, {
        query: args.query,
        score: x.score,
        matchLevel: x.matchLevel,
        source: x.source,
        confidence: x.confidence ?? null,
        reasons: x.reasons,
      }));
      return { content: [{ type: "text", text: JSON.stringify({
        total: output.length,
        mode: r.rerank?.applied ? "auto (fusion + llm-rerank)" : "auto (fusion)",
        decision: r.decision,
        confidence: r.confidence,
        calibration: describeConfidence(r.confidence),
        fallbackHint: r.fallbackHint,
        source: r.source,
        agentConsistentCount: r.agentConsistentCount,
        l2Leads: r.l2Leads,
        matched: r.matched,
        totalCandidates: r.totalCandidates,
        rerank: r.rerank ?? null,
        results: output,
      }, null, 2) }] };
    } catch (err) {
      return server.createToolError(`搜尋失敗: ${err.message}`);
    }
  }
);

server.tool(
  "get_tool_detail",
  "取得指定工具的完整註冊資訊（大型集合預設僅回傳前 10 筆 subTools 預覽以避免 Context 膨脹）",
  {
    tool_id: z.string().min(1).describe("工具 ID"),
    includeSubTools: z.boolean().optional().describe("是否回傳完整 subTools 清單（預設 false）"),
  },
  async (args) => {
    const tool = getToolById(args.tool_id);
    if (!tool) {
      return { content: [{ type: "text", text: JSON.stringify({ error: `找不到工具: ${args.tool_id}` }) }], isError: true };
    }
    if (!args.includeSubTools && Array.isArray(tool.subTools) && tool.subTools.length > 10) {
      const compact = {
        ...tool,
        subToolCount: tool.subTools.length,
        subTools: tool.subTools.slice(0, 10),
        _subToolsTruncated: true,
      };
      return { content: [{ type: "text", text: JSON.stringify(compact, null, 2) }] };
    }
    return { content: [{ type: "text", text: JSON.stringify(tool, null, 2) }] };
  }
);

server.tool(
  "explain_tool",
  "影片式四面向解說單一工具：定位與痛點／安裝與用法／適用與限制／競品比較。" +
  "適合 agent 在決定是否調度某工具前，先向使用者清楚說明它是什麼、怎麼用、何時不要用。",
  {
    tool_id: z.string().min(1).describe("工具 ID"),
  },
  async (args) => {
    try {
      const tools = loadRegistry().tools;
      const tool = tools.find((t) => t.id === args.tool_id);
      if (!tool) {
        return { content: [{ type: "text", text: JSON.stringify({ error: `找不到工具: ${args.tool_id}` }) }], isError: true };
      }
      const { explainTool } = await import("./core/explain.js");
      const explanation = explainTool(tool, tools);
      return { content: [{ type: "text", text: JSON.stringify(explanation, null, 2) }] };
    } catch (err) {
      return server.createToolError(`工具解說失敗: ${err.message}`);
    }
  }
);

// === Async Job Execution (Phase 5) ===

server.tool(
  "run_tool_async",
  "提交工具執行任務至背景作業系統",
  {
    tool_id: z.string().min(1).describe("工具 ID"),
    args: z.array(z.string()).optional().describe("引數陣列"),
    timeout_seconds: z.number().min(10).max(600).optional().describe("超時秒數（預設 120）"),
  },
  async (args) => {
    const toolId = args.tool_id;
    const toolArgs = args.args || [];
    const tool = getToolById(toolId);
    if (!tool) {
      return { content: [{ type: "text", text: JSON.stringify({ error: `找不到工具: ${toolId}` }) }], isError: true };
    }
    const { installTool } = await import("./core/installer.js");
    const targetPath = join(__dirname, ".temp");
    const { job_id } = createJob({ tool_id: toolId, args: toolArgs, tool, targetPath, timeout_seconds: args.timeout_seconds });
    const { executeJob } = await import("./core/job-manager.js");
    executeJob(job_id); // fire and forget — caller polls via get_job_status
    const telemetry = await getTelemetry();
    if (telemetry) telemetry.recordTrace(toolId, toolArgs, -1, 0, "Job started");
    return { content: [{ type: "text", text: JSON.stringify({ job_id, status: "pending", message: "使用 get_job_status 查詢進度" }, null, 2) }] };
  }
);

server.tool(
  "get_job_status",
  "查詢作業執行狀態與結果",
  { job_id: z.string().min(1).describe("作業 ID") },
  async (args) => {
    const job = getJob(args.job_id);
    if (!job) return { content: [{ type: "text", text: JSON.stringify({ error: `找不到作業: ${args.job_id}` }) }], isError: true };
    return { content: [{ type: "text", text: JSON.stringify({
      job_id: job.job_id, tool_id: job.tool_id, status: job.status,
      exit_code: job.exit_code, stdout: job.stdout?.slice(0, 5000),
      stderr: job.stderr?.slice(0, 2000), error: job.error,
      duration_ms: job.duration_ms, created_at: job.created_at, completed_at: job.completed_at,
    }, null, 2) }] };
  }
);

server.tool(
  "cancel_job",
  "取消進行中的作業",
  { job_id: z.string().min(1).describe("作業 ID") },
  async (args) => {
    const result = cancelJob(args.job_id);
    return { content: [{ type: "text", text: JSON.stringify(result) }], isError: !result.success };
  }
);

server.tool(
  "list_jobs",
  "列出近期作業記錄",
  {
    limit: z.number().min(1).max(50).optional().describe("數量（預設 20）"),
    status: z.enum(["pending", "running", "completed", "failed", "cancelled", "timeout"]).optional(),
    tool_id: z.string().optional(),
  },
  async (args) => {
    const jobs = listJobs({ limit: args.limit || 20, status: args.status, tool_id: args.tool_id });
    return { content: [{ type: "text", text: JSON.stringify({
      total: jobs.length,
      jobs: jobs.map((j) => ({ job_id: j.job_id, tool_id: j.tool_id, status: j.status, created_at: j.created_at, completed_at: j.completed_at, duration_ms: j.duration_ms })),
    }, null, 2) }] };
  }
);

server.tool(
  "get_job_stats",
  "取得作業統計資訊",
  {},
  async () => {
    return { content: [{ type: "text", text: JSON.stringify(getStats(), null, 2) }] };
  }
);

// === Skill Discovery Tools (Phase 6) ===

server.tool(
  "find_skill",
  "搜尋 AI Agent Skills（支援 skills.sh 與 GitHub 多來源聚合）",
  {
    query: z.string().min(1).describe("搜尋關鍵字（例如 'pdf', 'typescript testing', 'ppt'）"),
    limit: z.number().min(1).max(50).optional().describe("回傳結果數量上限（預設 10）"),
  },
  async (args) => {
    try {
      if (!isSkillCliAvailable()) {
        return { 
          content: [{ 
            type: "text", 
            text: JSON.stringify({ 
              success: false, 
              error: "npx skills CLI 暫時不可用",
              hint: "請確保已安裝 Node.js 和 npx" 
            }) 
          }],
          isError: true 
        };
      }

      const skills = await searchAllSkills(args.query, args.limit || 10);
      
      return { 
        content: [{ 
          type: "text", 
          text: JSON.stringify({ 
            success: true, 
            count: skills.length,
            query: args.query,
            skills: skills.map(s => ({
              id: s.id,
              name: s.name,
              description: s.description,
              source: s.source,
              url: s.url,
              installs: s.installs,
              tags: s.tags,
              score: s.score
            }))
          }, null, 2) 
        }] 
      };
    } catch (err) {
      return server.createToolError(`搜尋技能失敗: ${err.message}`);
    }
  }
);

server.tool(
  "install_skill",
  "安裝 AI Agent Skill",
  {
    skill_id: z.string().min(1).describe("技能 ID（格式：owner/repo@skill-name 或完整 URL）"),
    global: z.boolean().optional().describe("是否全域安裝（預設 false）"),
    agent: z.string().optional().describe("指定目標 Agent（例如 'claude-code', 'cursor'）"),
  },
  async (args) => {
    try {
      const result = await installSkill(args.skill_id, {
        global: args.global || false,
        agent: args.agent || null
      });

      return { 
        content: [{ 
          type: "text", 
          text: JSON.stringify(result, null, 2) 
        }] 
      };
    } catch (err) {
      return server.createToolError(`安裝技能失敗: ${err.message}`);
    }
  }
);

server.tool(
  "plan_tool_chain",
  "把多步驟任務拆解成一組可搭配使用的工具鏈（走融合引擎，非單一最佳解），每步附驗證設計與協作訊號。" +
  "建議：由你（agent）先把任務拆成一步一個關注點，每步寫成「動作＋對象＋技術名」，以 steps 傳入；" +
  "回應的 agentChecklist 列出你接著該做的事（拆開過粗的步驟、工具庫缺口改用一般套件、低信心步驟比對候選、跨步重複、把 verify 改寫成可執行檢查）。" +
  "每一步都要覆核，不只低信心的步驟（實測首選只有約 4 成合適）：讀候選說明確認用途對得上、核對禁用場景與技術棧衝突；" +
  "no-match 不等於庫裡沒有，先看前 3 名；首選是集合工具時，對該步呼叫 search_tools 取得 matchedSubTools 並採用具名技能；" +
  "後面的步驟能由前面已選的工具涵蓋就沿用。",
  {
    task: z.string().min(1).describe("任務描述（整體目標；未提供 steps 時以『然後／接著／逗號』等切分步驟）"),
    steps: z.array(z.string().min(1)).max(20).optional().describe("agent 已拆好的步驟，一步一個關注點（建議提供；提供時不再啟發式切分、也不比對配方庫）"),
    topK: z.number().min(1).max(10).optional().describe("每個步驟保留幾個備選工具（預設 3）"),
  },
  async (args) => {
    try {
      const tools = loadRegistry().tools;
      const agentSteps = Array.isArray(args.steps) ? args.steps : [];
      // 人工驗證配方庫（Batch 3b）：命中即採用，回應帶 source 標記；未命中走原規劃。
      // agent 自行拆步時跳過配方：配方是整段任務的固定拆法，會蓋掉 agent 的拆步。
      const { loadRecipes, matchRecipe } = await import("./core/recipes.js");
      const recipes = agentSteps.length ? null : loadRecipes();
      const recipe = recipes ? matchRecipe(args.task, recipes) : null;
        if (recipe) {
        const { deriveVerification } = await import("./core/verification.js");
        const recipeVerification = recipe.steps.map((s) => deriveVerification({
          action: s.action,
          inputFormat: s.input,
          outputFormat: s.output,
          recommendedTool: { id: s.toolId },
        }, tools));
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              task: args.task,
              source: "recipe-library",
              recipe,
              // 雙軌驗證（配方路徑）：與 planToolSet 路徑同格式
              verification: recipeVerification,
              validatedHow: recipe.validatedHow || null,
            }, null, 2),
          }],
        };
      }
      const { planToolSet } = await import("./core/tool-chain.js");
      const { attachVerification } = await import("./core/verification.js");
      const plan = attachVerification(
        planToolSet(tools, args.task, { topK: args.topK || 3, steps: agentSteps }), tools
      );
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            task: plan.task,
            totalSteps: plan.totalSteps,
            engine: plan.engine,
            asciiPipeline: plan.asciiPipeline,
            steps: plan.steps.map((s) => ({
              step: s.stepIndex,
              action: s.action,
              tool: s.recommendedTool ? {
                id: s.recommendedTool.id,
                name: s.recommendedTool.name,
                category: s.recommendedTool.category,
                useCase: displayText(
                  tools.find((t) => t.id === s.recommendedTool.id), 'useCase'
                ) || s.recommendedTool.useCase,
                install: s.recommendedTool.install,
              } : null,
              inputFormat: s.inputFormat,
              outputFormat: s.outputFormat,
              alternatives: s.alternatives,
              // 協作訊號（2026-12-22，向後相容新增）：agent 依此判斷要不要覆核、拆步或改用一般套件
              confidence: s.confidence ?? null,
              decision: s.decision ?? null,
              // 實測命中率（2026-12-23）：信心與標籤在真實專案上分不太出對錯，附數字讓 agent 不盡信
              calibration: s.calibration || null,
              lowConfidence: Boolean(s.lowConfidence),
              registryGap: Boolean(s.registryGap),
              fallbackHint: s.fallbackHint || null,
              candidates: s.candidates || [],
              needsDecomposition: Boolean(s.needsDecomposition),
              suggestedSubSteps: s.suggestedSubSteps || null,
              constraintHits: s.constraintHits || [],
              // 該步不能直接採用時為 true，此時 candidates[].adaptation 附可改造性評估
              needsAdaptation: Boolean(s.needsAdaptation),
              // 雙軌：每個開發步驟配對驗證設計（向後相容，舊消費端忽略即可）
              verify: s.verify || null,
            })),
            decomposedBy: plan.decomposedBy || null,
            crossStepIssues: plan.crossStepIssues || [],
            agentChecklist: plan.agentChecklist || [],
            summary: plan.summary,
            verificationMode: plan.verificationMode || null,
          }, null, 2),
        }],
      };
    } catch (err) {
      return server.createToolError(`工具鏈規劃失敗: ${err.message}`);
    }
  }
);

server.tool(
  "clarify_requirement",
  "需求收斂追問：當工具選用不確定時，回傳一個最能有效區分候選的問題。" +
  "使用者回答後把答案帶回本工具，可逐步收斂到正確工具。" +
  "若系統已經有高置信度答案，就不會提問（shouldAsk=false）。",
  {
    query: z.string().min(1).describe("需求描述"),
    answers: z.record(z.string()).optional().describe(
      "已回答的維度與值，例如 { language: 'Python' }、{ install: 'npm' }。" +
      "值可用 '__any__' 表示不限。"
    ),
    topK: z.number().min(2).max(20).optional().describe("納入考量的候選數（預設 5）"),
  },
  async (args) => {
    try {
      const tools = loadRegistry().tools;
      const { retrieve } = await import("./core/retrieval-fusion.js");
      const { planClarification, applyAnswer, CLARIFY_DIMENSIONS } = await import("./core/clarifier.js");

      // 1. 先把已回答的維度併進查詢，讓檢索本身也吃到這些約束
      const answers = args.answers || {};
      const suffix = Object.entries(answers)
        .filter(([, v]) => v && v !== '__any__')
        .map(([, v]) => v).join(' ');
      const query = suffix ? `${args.query} ${suffix}` : args.query;

      const r = retrieve(tools, query, { topK: args.topK || 5 });
      const byId = new Map(tools.map((t) => [t.id, t]));

      // 2. 收斂：依已回答的維度過濾候選（高置信時不做，避免誤殺）
      let candidates = r.results;
      const applied = [];
      for (const [dim, val] of Object.entries(answers)) {
        if (!CLARIFY_DIMENSIONS.some((d) => d.key === dim)) continue;
        const res = applyAnswer(candidates, tools, dim, val);
        candidates = res.candidates;
        applied.push({ dimension: dim, value: val, dropped: res.dropped });
      }

      // 3. 高置信 → 不提問，直接給答案
      const confident = r.decision === 'adopt' && (r.confidence ?? 0) >= 0.35;
      const plan = planClarification(candidates, tools, {
        asked: Object.keys(answers),
        topN: args.topK || 5,
        decision: r.decision,
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            query: args.query,
            effectiveQuery: query,
            decision: r.decision,
            confidence: r.confidence,
            // 不確定時才提問——這是本工具的核心設計
            shouldAsk: !confident && plan.shouldAsk,
            skipReason: confident ? '已達高置信度，直接給答案' : plan.reason,
            question: (!confident && plan.shouldAsk) ? {
              dimension: plan.question.key,
              label: plan.question.label,
              prompt: plan.question.question,
              options: plan.question.options.map((o) => o.value),
            } : null,
            appliedAnswers: applied,
            candidates: candidates.slice(0, args.topK || 5).map((x) => ({
              id: x.id,
              name: byId.get(x.id)?.name || x.name,
              category: x.category,
              description: displayText(byId.get(x.id), 'description').slice(0, 200),
              score: x.score,
            })),
          }, null, 2),
        }],
      };
    } catch (err) {
      return server.createToolError(`需求收斂失敗: ${err.message}`);
    }
  }
);

server.tool(
  "plan_ingestion",
  "規劃『素材 → 可用筆記』的擷取管線（LLM Wiki 的 Capture 層）。" +
  "適合「我有一堆 PDF／網頁／錄音，要怎麼變成知識庫」這類需求。",
  {
    source: z.string().min(1).describe("素材類型：pdf / web / audio / video / book"),
    topK: z.number().min(1).max(10).optional().describe("每個階段保留幾個備選工具（預設 3）"),
  },
  async (args) => {
    try {
      const tools = loadRegistry().tools;
      const { planIngestion } = await import("./core/ingestion.js");
      const plan = planIngestion(tools, args.source, { topK: args.topK || 3 });
      if (!plan) {
        return server.createToolError(
          `不支援的素材類型：${args.source}。可用：${['pdf','web','audio','video','book'].join(' / ')}`
        );
      }
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            sourceType: plan.sourceType,
            label: plan.label,
            hint: plan.hint,
            totalSteps: plan.totalSteps,
            asciiPipeline: plan.asciiPipeline,
            stages: plan.stages.map((s) => ({
              step: s.stepIndex,
              stage: s.label,
              tool: s.recommendedTool ? {
                id: s.recommendedTool.id,
                name: s.recommendedTool.name,
                category: s.recommendedTool.category,
                install: s.recommendedTool.install,
              } : null,
              warning: s.warning,
              alternatives: s.alternatives,
            })),
            summary: plan.summary,
          }, null, 2),
        }],
      };
    } catch (err) {
      return server.createToolError(`擷取管線規劃失敗: ${err.message}`);
    }
  }
);

async function main() {
  try {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[MCP] Tool-Calling MCP v2.0 已啟動 (STDIO)");
    console.error("[MCP] Async job system enabled");
  } catch (err) {
    console.error("[MCP] 啟動失敗:", err.message);
    process.exit(1);
  }
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main();
}
