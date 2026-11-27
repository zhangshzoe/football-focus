import { deVig } from "./asian-market.js";

const SPORTTERY_GATEWAY = "https://webapi.sporttery.cn/gateway/uniform/football";
const CONTEXT_CACHE = new Map();
const CONTEXT_TTL_MS = 10 * 60 * 1000;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finite = (value) => Number.isFinite(Number(value));

/**
 * Parse official rank tag like "[意甲6]", "[瑞超10]", "[Group D1]" into numeric rank and competition type.
 */
export function parseOfficialRank(rankValue) {
  const text = String(rankValue || "").trim();
  if (!text) return null;
  const isGroup = /group|小组/i.test(text);
  const match = text.match(/(\d+)\s*\]?$/);
  if (!match) return null;
  const rank = Number(match[1]);
  if (!Number.isInteger(rank) || rank < 1 || rank > 36) return null;
  return { rank, isGroup, raw: text };
}

/**
 * Compute pre-match fundamental & market-microstructure priors from available pre-match inputs.
 * Deterministic and pure: safe for both live prediction and historical replay.
 */
export function computePrematchPrior(input = {}) {
  const companies = Array.isArray(input.companies) ? input.companies : [];
  const official = input.official || {};
  const fundamental = input.prematchContext || input.matchContext || official.prematchContext || null;

  // 1. Sharp bookmaker (Pinnacle = 22) & multi-company movement momentum
  const companyQuotes = companies
    .map((row) => ({
      companyId: row.companyId,
      liveHad: deVig([row.win, row.draw, row.lose], 3),
      firstHad: deVig([row.firstWin, row.firstDraw, row.firstLose], 3),
      handicapDelta:
        finite(row.handicap) && finite(row.firstHandicap)
          ? Number(row.handicap) - Number(row.firstHandicap)
          : 0,
      totalDelta:
        finite(row.total) && finite(row.firstTotal) && Number(row.total) > 0 && Number(row.firstTotal) > 0
          ? Number(row.total) - Number(row.firstTotal)
          : 0,
    }))
    .filter((row) => row.liveHad);

  const sharpRow = companyQuotes.find((row) => row.companyId === 22);
  const movementRows = companyQuotes.filter((row) => row.firstHad);
  const meanShift = [0, 1, 2].map((index) =>
    movementRows.length
      ? movementRows.reduce(
          (sum, row) => sum + (row.liveHad[index] - row.firstHad[index]),
          0,
        ) / movementRows.length
      : 0,
  );
  const meanHandicapDelta = companyQuotes.length
    ? companyQuotes.reduce((sum, row) => sum + row.handicapDelta, 0) / companyQuotes.length
    : 0;
  const meanTotalDelta = companyQuotes.length
    ? companyQuotes.reduce((sum, row) => sum + row.totalDelta, 0) / companyQuotes.length
    : 0;

  // 2. Table Rank / Elo strength difference prior
  const homeRankInfo = parseOfficialRank(official.homeRank);
  const awayRankInfo = parseOfficialRank(official.awayRank);
  let rankDiff = 0;
  let rankLambdaDelta = 0;
  let hasRankPrior = false;
  if (
    homeRankInfo &&
    awayRankInfo &&
    homeRankInfo.isGroup === awayRankInfo.isGroup &&
    (homeRankInfo.isGroup ? Math.max(homeRankInfo.rank, awayRankInfo.rank) <= 8 : Math.max(homeRankInfo.rank, awayRankInfo.rank) <= 24)
  ) {
    hasRankPrior = true;
    const scale = homeRankInfo.isGroup ? 4 : 16;
    rankDiff = clamp((awayRankInfo.rank - homeRankInfo.rank) / scale, -1.25, 1.25);
    // Positive rankDiff means home team is ranked higher (e.g. rank 2 vs rank 14)
    rankLambdaDelta = clamp(rankDiff * 0.14, -0.18, 0.18);
  }

  // 3. Recent form attack/defense xG prior & schedule fatigue (when prematchContext is present)
  let formHomeLambda = null;
  let formAwayLambda = null;
  let restDaysDelta = 0;
  let injuryPenaltyHome = 0;
  let injuryPenaltyAway = 0;
  let hasFormPrior = false;

  const homeForm = fundamental?.recent?.home || fundamental?.homeForm;
  const awayForm = fundamental?.recent?.away || fundamental?.awayForm;
  if (
    homeForm &&
    awayForm &&
    Number(homeForm.matches) >= 3 &&
    Number(awayForm.matches) >= 3 &&
    finite(homeForm.goalsFor) &&
    finite(homeForm.goalsAgainst) &&
    finite(awayForm.goalsFor) &&
    finite(awayForm.goalsAgainst)
  ) {
    hasFormPrior = true;
    const hMatches = Number(homeForm.matches);
    const aMatches = Number(awayForm.matches);
    const hGf = Number(homeForm.goalsFor) / hMatches;
    const hGa = Number(homeForm.goalsAgainst) / hMatches;
    const aGf = Number(awayForm.goalsFor) / aMatches;
    const aGa = Number(awayForm.goalsAgainst) / aMatches;

    // Empirical Bayes shrinkage toward standard football mean (1.42 home, 1.15 away)
    const shrinkH = clamp(hMatches / (hMatches + 5), 0.3, 0.72);
    const shrinkA = clamp(aMatches / (aMatches + 5), 0.3, 0.72);
    const rawHome = (hGf * 0.55 + aGa * 0.45) * 1.06;
    const rawAway = (aGf * 0.55 + hGa * 0.45) * 0.94;
    formHomeLambda = clamp(1.42 * (1 - shrinkH) + rawHome * shrinkH, 0.45, 3.2);
    formAwayLambda = clamp(1.15 * (1 - shrinkA) + rawAway * shrinkA, 0.35, 2.8);

    if (finite(homeForm.restCalendarDays) && finite(awayForm.restCalendarDays)) {
      const hRest = clamp(Number(homeForm.restCalendarDays), 2, 10);
      const aRest = clamp(Number(awayForm.restCalendarDays), 2, 10);
      restDaysDelta = hRest - aRest;
      const fatigueShift = clamp(restDaysDelta * 0.018, -0.07, 0.07);
      formHomeLambda = clamp(formHomeLambda + fatigueShift, 0.4, 3.3);
      formAwayLambda = clamp(formAwayLambda - fatigueShift, 0.35, 2.9);
    }
  }

  if (Array.isArray(fundamental?.injuries) && fundamental.injuries.length) {
    const hInj = fundamental.injuries.filter((item) => item.side === "home").length;
    const aInj = fundamental.injuries.filter((item) => item.side === "away").length;
    injuryPenaltyHome = clamp(hInj * 0.025, 0, 0.12);
    injuryPenaltyAway = clamp(aInj * 0.025, 0, 0.12);
    if (formHomeLambda !== null && formAwayLambda !== null) {
      formHomeLambda = clamp(formHomeLambda - injuryPenaltyHome + injuryPenaltyAway * 0.5, 0.4, 3.3);
      formAwayLambda = clamp(formAwayLambda - injuryPenaltyAway + injuryPenaltyHome * 0.5, 0.35, 2.9);
    }
  }

  // Combine into an expected goal difference & total goals prior
  const activeModels = [
    "sharp-pinnacle-anchor",
    "ttg-8way-joint-constraint",
    ...(movementRows.length ? ["odds-movement-momentum"] : []),
    ...(hasRankPrior ? ["official-rank-strength-prior"] : []),
    ...(hasFormPrior ? ["recent-form-attack-defense-xg"] : []),
  ];

  return {
    version: "prematch-prior-v1",
    activeModels,
    hasRankPrior,
    hasFormPrior,
    homeRank: homeRankInfo?.raw || null,
    awayRank: awayRankInfo?.raw || null,
    rankDiff,
    rankLambdaDelta,
    formHomeLambda,
    formAwayLambda,
    restDaysDelta,
    injuryCounts: {
      home: Array.isArray(fundamental?.injuries)
        ? fundamental.injuries.filter((item) => item.side === "home").length
        : 0,
      away: Array.isArray(fundamental?.injuries)
        ? fundamental.injuries.filter((item) => item.side === "away").length
        : 0,
    },
    sharpHad: sharpRow?.liveHad || null,
    meanShift,
    meanHandicapDelta,
    meanTotalDelta,
  };
}

/**
 * Fetch pre-match fundamental context from Sporttery gateway (recent results, form, injuries, upcoming schedule).
 * Never throws; returns null or partial context within a tight timeout budget so prediction latency stays fast.
 */
export async function fetchPrematchContext(match, { timeoutMs = 3500 } = {}) {
  const id = String(match?.officialMatchId || match?.matchId || "").trim();
  const kickoff = Date.parse(match?.kickoffAt || "");
  if (!/^\d+$/.test(id)) return null;
  if (Number.isFinite(kickoff) && Date.now() >= kickoff) return null;

  const cached = CONTEXT_CACHE.get(id);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const headers = {
    Referer: `https://www.sporttery.cn/jc/zqdz/index.html?showType=3&mid=${id}`,
    "User-Agent": "Mozilla/5.0 (compatible; Personal-Football-Lab/1.0)",
    Accept: "application/json",
  };

  const fetchEndpoint = async (path) => {
    const response = await fetch(`${SPORTTERY_GATEWAY}/${path}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    if (String(payload?.errorCode) !== "0" || !payload?.value) return null;
    return {
      value: payload.value,
      sourceUrl: `${SPORTTERY_GATEWAY}/${path}`,
      observedAt: new Date().toISOString(),
    };
  };

  try {
    const [headRes, resultRes, injuryRes] = await Promise.allSettled([
      fetchEndpoint(`getMatchHeadV1.qry?source=web&sportteryMatchId=${id}`),
      fetchEndpoint(`getMatchResultV1.qry?sportteryMatchId=${id}&termLimits=10&tournamentFlag=0&homeAwayFlag=0`),
      fetchEndpoint(`getInjurySuspensionV1.qry?sportteryMatchId=${id}`),
    ]);

    const head = headRes.status === "fulfilled" ? headRes.value?.value : null;
    const resultData = resultRes.status === "fulfilled" ? resultRes.value?.value : null;
    const injuryData = injuryRes.status === "fulfilled" ? injuryRes.value?.value : null;
    const observedAt = new Date().toISOString();

    const homeTeamId = String(head?.uniformHomeTeamId || "");
    const awayTeamId = String(head?.uniformAwayTeamId || "");

    const parseSideForm = (side, teamId) => {
      const list = Array.isArray(resultData?.[side]?.matchList)
        ? resultData[side].matchList.slice(0, 10)
        : [];
      let matches = 0,
        goalsFor = 0,
        goalsAgainst = 0,
        wins = 0,
        draws = 0,
        losses = 0,
        lastMatchDate = null;
      for (const row of list) {
        const scoreMatch = String(row.fullCourtGoal || "").trim().match(/^(\d+)\s*:\s*(\d+)$/);
        const h = scoreMatch ? Number(scoreMatch[1]) : Number(row.homeTeamFullCourtGoalCnt);
        const a = scoreMatch ? Number(scoreMatch[2]) : Number(row.awayTeamFullCourtGoalCnt);
        if (!Number.isInteger(h) || !Number.isInteger(a) || h < 0 || a < 0) continue;
        const date = String(row.matchDate || "").slice(0, 10);
        if (date && (!lastMatchDate || date > lastMatchDate)) lastMatchDate = date;
        const isHome = teamId
          ? String(row.uniformHomeTeamId || "") === teamId
          : side === "home";
        const gf = isHome ? h : a;
        const ga = isHome ? a : h;
        matches++;
        goalsFor += gf;
        goalsAgainst += ga;
        if (gf > ga) wins++;
        else if (gf === ga) draws++;
        else losses++;
      }
      const kickoffDate = Number.isFinite(kickoff)
        ? new Date(kickoff).toISOString().slice(0, 10)
        : null;
      const restCalendarDays =
        lastMatchDate && kickoffDate
          ? Math.max(
              1,
              Math.floor(
                (Date.parse(`${kickoffDate}T00:00:00Z`) - Date.parse(`${lastMatchDate}T00:00:00Z`)) /
                  86400000,
              ),
            )
          : null;
      return matches > 0
        ? { matches, goalsFor, goalsAgainst, wins, draws, losses, lastMatchDate, restCalendarDays }
        : null;
    };

    const homeRecent = parseSideForm("home", homeTeamId);
    const awayRecent = parseSideForm("away", awayTeamId);

    const injuries = [];
    for (const side of ["home", "away"]) {
      const list = Array.isArray(injuryData?.[side]?.injuriesAndSuspensionsList)
        ? injuryData[side].injuriesAndSuspensionsList.slice(0, 12)
        : [];
      for (const item of list) {
        if (item?.personName && (Number(item.injuryFlag) === 1 || Number(item.suspensionFlag) === 1)) {
          injuries.push({
            side,
            player: String(item.personName),
            position: String(item.playerPositionDesc || ""),
            type: Number(item.injuryFlag) === 1 ? "injury" : "suspension",
          });
        }
      }
    }

    if (!head && !homeRecent && !awayRecent && !injuries.length) return null;

    const context = {
      officialMatchId: id,
      observedAt,
      sourceUrl: `https://www.sporttery.cn/jc/zqdz/index.html?showType=3&mid=${id}`,
      recent: homeRecent || awayRecent ? { home: homeRecent, away: awayRecent } : null,
      injuries,
      competition: head
        ? {
            season: String(head.seasonName || ""),
            phase: String(head.phaseName || ""),
            group: String(head.groupName || ""),
            homeRanking: String(head.wbsjStats?.home?.ranking || match?.homeRank || ""),
            awayRanking: String(head.wbsjStats?.away?.ranking || match?.awayRank || ""),
          }
        : null,
    };
    CONTEXT_CACHE.set(id, { value: context, expiresAt: Date.now() + CONTEXT_TTL_MS });
    return context;
  } catch {
    return null;
  }
}

export async function fetchPrematchContextBatch(matches = [], options = {}) {
  const valid = (Array.isArray(matches) ? matches : []).filter((m) =>
    /^\d+$/.test(String(m?.officialMatchId || m?.matchId || "")),
  );
  const out = new Map();
  let cursor = 0;
  const concurrency = Math.min(4, valid.length);
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < valid.length) {
        const current = valid[cursor++];
        const id = String(current.officialMatchId || current.matchId);
        const ctx = await fetchPrematchContext(current, options);
        if (ctx) out.set(id, ctx);
      }
    }),
  );
  return out;
}
