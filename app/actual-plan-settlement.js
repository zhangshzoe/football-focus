import {MARKET_META} from "./purchase-plan-engine.js";
import {resultCandidateDates} from "./result-recovery.js";
const safeNumber=value=>Number.isFinite(Number(value))?Number(value):0;
const dateOnly=value=>String(value||"").match(/\d{4}-\d{2}-\d{2}/)?.[0]||"";
const resultFromScore = (score) => {
  const [home, away] = String(score || "")
    .split(":")
    .map(Number);
  return !Number.isFinite(home) || !Number.isFinite(away)
    ? ""
    : home > away
      ? "胜"
      : home === away
        ? "平"
        : "负";
};
const officialScorePick = (score) => {
  const text = String(score || "").trim();
  if (MARKET_META.score.labels.includes(text)) return text;
  return /^\d+:\d+$/.test(text) ? `${resultFromScore(text)}其他` : text;
};

const zonedTime = (value) => {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(text)) return NaN;
  return Date.parse(text);
};
export function settlePurchasePlan(plan, results, { now = Date.now() } = {}) {
  if (plan.status === "unavailable") return plan;
  const lookup = new Map();
  for (const result of results || []) {
    const date = dateOnly(result.date || result.matchDate);
    if ((result.officialMatchId || result.matchId) && date)
      lookup.set(`official:${String(result.officialMatchId || result.matchId)}|${date}`, result);
    if (result.id && date) lookup.set(`display:${String(result.id)}|${date}`, result);
  }
  let unresolved = false,
    hasVoid = false,
    hasSettledVoid = false,
    hasCorrection = false;
  const items = plan.items.map((item) => {
    const dates=resultCandidateDates(item,dateOnly(item.salesDate || item.matchDate || item.kickoffAt));
    const result=item.resultIdentityPending?null:dates.map(date=>item.officialMatchId
      ?lookup.get(`official:${item.officialMatchId}|${date}`)
      :lookup.get(`display:${item.matchId}|${date}`)).find(Boolean);
    if (!result) {
      unresolved = true;
      const kickoff = zonedTime(item.kickoffAt),
        finished =
          /finish|complete|ended/.test(String(item.matchStatus || "").toLowerCase()) ||
          (Number.isFinite(kickoff) && now >= kickoff + 3 * 3600000);
      return {
        ...item,
        settlementState: finished ? "awaiting_official_result" : "waiting_match",
        actual: finished ? "等待官方结果" : "待赛",
        result: finished ? "已完赛待官方结果" : "待赛",
      };
    }
    const status = String(result.status || "").toLowerCase();
    if (/cancel|void|invalid|abandon/.test(status)) {
      if (result.voidRule === "odds_one") {
        hasSettledVoid = true;
        return {
          ...item,
          settlementState: "void_settled",
          settlementOdd: 1,
          actual: "无效（按1.00结算）",
          result: "无效结算",
        };
      }
      hasVoid = true;
      return { ...item, settlementState: "void", actual: "无效", result: "等待规则确认" };
    }
    if (/postpon/.test(status)) {
      unresolved = true;
      return { ...item, settlementState: "postponed", actual: "延期", result: "延期" };
    }
    const hhadActual = result.hhadResult
        ? `让${String(result.hhadResult).match(/[胜平负](?!.*[胜平负])/)?.[0] || ""}`
        : "",
      totalRaw = String(result.totalGoalsResult || "").replace(/\s/g, "");
    const totalMarketParts = /^(\d{1,2})\+?球?$/.exec(totalRaw);
    const totalFromMarket = totalMarketParts
      ? Number(totalMarketParts[1]) >= 7
        ? "7+球"
        : `${Number(totalMarketParts[1])}球`
      : "";
    const scoreParts = /^(\d{1,2}):(\d{1,2})$/.exec(String(result.fullScore || "").trim());
    const finalScore = scoreParts ? scoreParts[0] : "";
    const goalCount = scoreParts ? Number(scoreParts[1]) + Number(scoreParts[2]) : null;
    const totalFromScore = scoreParts ? (goalCount >= 7 ? "7+球" : `${goalCount}球`) : "";
    const actual =
      item.market === "had"
        ? result.hadResult || resultFromScore(result.fullScore)
        : item.market === "hhad"
          ? hhadActual
          : item.market === "score"
            ? officialScorePick(result.scoreResult || result.fullScore)
            : item.market === "total"
              ? totalFromMarket || totalFromScore
              : /^[胜平负]{2}$/.test(String(result.halfFullResult || ""))
                ? result.halfFullResult
                : result.halfScore && result.fullScore
                  ? `${resultFromScore(result.halfScore)}${resultFromScore(result.fullScore)}`
                  : "";
    if (!actual) {
      unresolved = true;
      return {
        ...item,
        settlementState: "field_pending",
        finalScore,
        actual: "字段待补",
        result: "字段待补",
      };
    }
    const corrected = /correct|revise|订正/.test(status);
    if (corrected) hasCorrection = true;
    const picks =
      Array.isArray(item.picks) && item.picks.length
        ? item.picks.map((selection) => selection.pick)
        : [item.pick];
    return {
      ...item,
      finalScore,
      actual,
      result: picks.includes(actual) ? "命中" : "未中",
      settlementState: corrected ? "corrected" : "settled",
    };
  });
  const resolved = items.filter((item) =>
      ["settled", "corrected", "void_settled"].includes(item.settlementState),
    ),
    // Every purchased combination in an N-to-1 ticket includes every leg.
    // A verified miss eliminates them all, even while other legs await results.
    hasConfirmedLoss = resolved.some((item) => item.result === "未中"),
    won =
      !unresolved &&
      !hasVoid &&
      resolved.length === items.length &&
      items.every((item) => item.result === "命中" || item.settlementState === "void_settled");
  const status = !hasConfirmedLoss && hasVoid
    ? "void"
    : !hasConfirmedLoss && unresolved
      ? items.some((item) => item.settlementState === "field_pending")
        ? "field_pending"
        : items.some((item) => item.settlementState === "postponed")
          ? "postponed"
          : items.some((item) => item.settlementState === "awaiting_official_result")
            ? "awaiting_result"
            : "pending"
      : hasCorrection
        ? won
          ? "corrected_won"
          : "corrected_lost"
        : hasSettledVoid
          ? won
            ? "void_won"
            : "void_lost"
          : won
            ? "won"
            : "lost";
  // Each purchased selection on a void leg survives as a separate 1.00 combination.
  const winningSelections = items.map((item) =>
      item.settlementState === "void_settled"
        ? { odd: Math.max(1, item.picks?.length || 0) }
        : (item.picks || []).find((selection) => selection.pick === item.actual) || {
            odd: item.odd || 0,
          },
    ),
    simulatedReturn = won
      ? 2 * winningSelections.reduce((value, item) => value * safeNumber(item.odd), 1)
      : 0;
  return { ...plan, items, status, simulatedReturn };
}
