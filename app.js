const leagues = {
  "UEFA Champions League": { espn: "uefa.champions", odds: "soccer_uefa_champs_league" },
  "UEFA Europa League": { espn: "uefa.europa", odds: "soccer_uefa_europa_league" },
  EPL: { espn: "eng.1", odds: "soccer_epl" },
  "La Liga": { espn: "esp.1", odds: "soccer_spain_la_liga" },
  "Serie A": { espn: "ita.1", odds: "soccer_italy_serie_a" },
  Bundesliga: { espn: "ger.1", odds: "soccer_germany_bundesliga" },
  "Ligue 1": { espn: "fra.1", odds: "soccer_france_ligue_one" },
  MLS: { espn: "usa.1", odds: "soccer_usa_mls" },
};

const state = { mode: "ev", fixtures: [], odds: [] };
const byId = (id) => document.getElementById(id);
const container = byId("slateCardsContainer");
const emptyState = byId("slateEmptyState");
const status = byId("slateMatchCount");

function localDateString(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function showMessage(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  byId("toastContainer").replaceChildren(toast);
  window.setTimeout(() => toast.remove(), 6000);
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

function readStandings(node, result = {}) {
  if (!node || typeof node !== "object") return result;
  if (Array.isArray(node)) {
    node.forEach((item) => readStandings(item, result));
    return result;
  }
  if (node.team && Array.isArray(node.stats)) {
    const stats = Object.fromEntries(node.stats.map((item) => [item.name, Number(item.value) || 0]));
    const goalsFor = stats.pointsFor ?? stats.goalsFor;
    const goalsAgainst = stats.pointsAgainst ?? stats.goalsAgainst;
    const games = stats.gamesPlayed;
    if (games > 0 && goalsFor != null && goalsAgainst != null) {
      result[node.team.displayName || node.team.name] = {
        scored: goalsFor / games,
        conceded: goalsAgainst / games,
      };
    }
    return result;
  }
  Object.values(node).forEach((value) => readStandings(value, result));
  return result;
}

function normalizeTeam(name) {
  return String(name || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(fc|afc|cf|sc|ac|as|club|united|city)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function findTeamStats(team, standings) {
  const normalized = normalizeTeam(team);
  const match = Object.entries(standings).find(([name]) => {
    const candidate = normalizeTeam(name);
    return candidate === normalized || candidate.includes(normalized) || normalized.includes(candidate);
  });
  return match?.[1] || null;
}

function poisson(k, lambda) {
  let factorial = 1;
  for (let i = 2; i <= k; i += 1) factorial *= i;
  return (lambda ** k * Math.exp(-lambda)) / factorial;
}

function getProbabilities(homeXg, awayXg) {
  const rho = -0.11;
  const maxGoals = 9;
  const home = Array.from({ length: maxGoals }, (_, i) => poisson(i, homeXg));
  const away = Array.from({ length: maxGoals }, (_, i) => poisson(i, awayXg));
  const result = { Home: 0, Draw: 0, Away: 0, "Over 2.5": 0, "Under 2.5": 0, "BTTS Yes": 0, "BTTS No": 0 };
  let total = 0;
  const matrix = [];

  for (let h = 0; h < maxGoals; h += 1) {
    matrix[h] = [];
    for (let a = 0; a < maxGoals; a += 1) {
      let probability = home[h] * away[a];
      if (h === 0 && a === 0) probability *= 1 - homeXg * awayXg * rho;
      else if (h === 0 && a === 1) probability *= 1 + homeXg * rho;
      else if (h === 1 && a === 0) probability *= 1 + awayXg * rho;
      else if (h === 1 && a === 1) probability *= 1 - rho;
      matrix[h][a] = Math.max(0, probability);
      total += matrix[h][a];
    }
  }

  for (let h = 0; h < maxGoals; h += 1) {
    for (let a = 0; a < maxGoals; a += 1) {
      const probability = matrix[h][a] / total;
      if (h > a) result.Home += probability;
      else if (h === a) result.Draw += probability;
      else result.Away += probability;
      if (h + a > 2) result["Over 2.5"] += probability;
      else result["Under 2.5"] += probability;
      if (h > 0 && a > 0) result["BTTS Yes"] += probability;
    }
  }
  result["BTTS No"] = 1 - result["BTTS Yes"];
  return result;
}

function parseOdds(games) {
  return games.map((game) => {
    const prices = { Home: 0, Draw: 0, Away: 0, "Over 2.5": 0, "Under 2.5": 0 };
    for (const bookmaker of game.bookmakers || []) {
      for (const market of bookmaker.markets || []) {
        if (market.key === "h2h") {
          for (const outcome of market.outcomes || []) {
            const name = outcome.name.toLowerCase();
            const side = name === "draw" ? "Draw"
              : normalizeTeam(outcome.name) === normalizeTeam(game.home_team) ? "Home"
                : normalizeTeam(outcome.name) === normalizeTeam(game.away_team) ? "Away" : null;
            if (side) prices[side] = Math.max(prices[side], Number(outcome.price) || 0);
          }
        } else if (market.key === "totals") {
          for (const outcome of market.outcomes || []) {
            if (Number(outcome.point) !== 2.5) continue;
            const side = outcome.name.toLowerCase() === "over" ? "Over 2.5" : "Under 2.5";
            prices[side] = Math.max(prices[side], Number(outcome.price) || 0);
          }
        }
      }
    }
    return { home: game.home_team, away: game.away_team, prices };
  });
}

function findOdds(fixture) {
  return state.odds.find((item) =>
    normalizeTeam(fixture.home) === normalizeTeam(item.home)
    && normalizeTeam(fixture.away) === normalizeTeam(item.away))?.prices || {};
}

function fairProbability(market, prices) {
  const odds = prices[market];
  if (!odds || odds <= 1) return 0;
  let group;
  if (["Home", "Draw", "Away"].includes(market)) group = ["Home", "Draw", "Away"];
  else if (market === "Over 2.5" || market === "Under 2.5") group = ["Over 2.5", "Under 2.5"];
  else return 1 / odds;
  const total = group.reduce((sum, key) => sum + (prices[key] > 1 ? 1 / prices[key] : 0), 0);
  return total ? (1 / odds) / total : 0;
}

function createText(tag, className, value) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = value;
  return element;
}

function makeCard(fixture) {
  const card = document.createElement("article");
  card.className = "match-card";
  const heading = document.createElement("div");
  heading.className = "flex flex-wrap items-start justify-between gap-2";
  const matchName = createText("h2", "text-base font-bold text-white", `${fixture.home} vs ${fixture.away}`);
  const kickoff = createText("p", "mt-1 font-mono text-xs text-gray-400", fixture.kickoff);
  const title = document.createElement("div");
  title.append(matchName, kickoff);
  heading.append(title, createText("span", "league-pill", fixture.league));
  card.append(heading);

  const marketList = document.createElement("div");
  marketList.className = "mt-4 space-y-2";
  let visibleMarkets = 0;
  const prices = findOdds(fixture);
  const probs = getProbabilities(fixture.homeXg, fixture.awayXg);
  const minEdge = Number(byId("edgeSlider").value) / 100;
  const kellyFraction = Number(byId("kellySlider").value);

  for (const market of ["Home", "Draw", "Away", "Over 2.5", "Under 2.5"]) {
    const probability = probs[market];
    const price = prices[market] || 0;
    const fair = price ? fairProbability(market, prices) : 0;
    const edge = price ? probability - fair : 0;
    if (state.mode === "ev" && (!price || edge <= minEdge)) continue;
    visibleMarkets += 1;

    const row = document.createElement("div");
    row.className = "market-row";
    const label = market === "Home" ? `Home · ${fixture.home}` : market === "Away" ? `Away · ${fixture.away}` : market;
    row.append(createText("span", "font-semibold text-gray-200", label));
    const detail = price
      ? `${(probability * 100).toFixed(1)}% model · ${price.toFixed(2)} odds · ${edge >= 0 ? "+" : ""}${(edge * 100).toFixed(1)}% edge`
      : `${(probability * 100).toFixed(1)}% model · odds unavailable`;
    row.append(createText("span", "font-mono text-xs text-gray-400", detail));
    if (price && edge > minEdge) {
      const b = price - 1;
      const kelly = Math.max(0, ((b * probability - (1 - probability)) / b) * kellyFraction) * 100;
      row.append(createText("span", "shrink-0 font-mono text-xs font-bold text-emerald-400", `Kelly ${kelly.toFixed(2)}%`));
    }
    marketList.append(row);
  }

  if (!visibleMarkets) {
    card.append(createText("p", "mt-3 rounded-lg bg-gray-950 p-3 text-sm text-gray-400", "No markets exceeded your minimum edge. Switch to All projections to view model probabilities."));
  } else {
    card.append(marketList);
  }
  card.append(createText("p", "mt-3 border-t border-gray-800 pt-3 font-mono text-xs text-gray-500", `Estimated goals: ${fixture.homeXg.toFixed(2)} – ${fixture.awayXg.toFixed(2)}`));
  return card;
}

function render() {
  container.replaceChildren();
  for (const fixture of state.fixtures) {
    const card = makeCard(fixture);
    if (state.mode === "all" || card.querySelector(".market-row") || card.querySelector("p")?.textContent.startsWith("No markets")) {
      container.append(card);
    }
  }
  emptyState.classList.toggle("hidden", state.fixtures.length > 0);
  status.textContent = `${state.fixtures.length} fixture${state.fixtures.length === 1 ? "" : "s"} loaded`;
}

async function loadFixtures() {
  const button = byId("runModelBtn");
  const spinner = byId("runBtnSpinner");
  button.disabled = true;
  spinner.classList.remove("hidden");
  container.replaceChildren();
  state.fixtures = [];
  state.odds = [];
  const leagueName = byId("leagueSelect").value;
  const league = leagues[leagueName];
  const date = byId("matchDateInput").value;
  const compactDate = date.replaceAll("-", "");
  byId("slateHeaderTitle").textContent = `${leagueName} Quant Slate · ${date}`;
  status.textContent = "Fetching fixtures…";

  try {
    const [standingsResult, fixturesResult] = await Promise.allSettled([
      fetchJson(`https://site.api.espn.com/apis/v2/sports/soccer/${league.espn}/standings`),
      fetchJson(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league.espn}/scoreboard?dates=${compactDate}`),
    ]);
    if (fixturesResult.status === "rejected") throw fixturesResult.reason;
    const standings = standingsResult.status === "fulfilled" ? readStandings(standingsResult.value) : {};
    const events = fixturesResult.value.events || [];
    if (!events.length) {
      state.fixtures = [];
      render();
      showMessage(`No ${leagueName} fixtures were returned for ${date}.`, "info");
      return;
    }

    const teams = Object.values(standings);
    const averageScored = teams.length ? teams.reduce((sum, team) => sum + team.scored, 0) / teams.length : 1.35;
    const averageConceded = teams.length ? teams.reduce((sum, team) => sum + team.conceded, 0) / teams.length : 1.35;
    state.fixtures = events.flatMap((event) => {
      const competitors = event.competitions?.[0]?.competitors || [];
      const home = competitors.find((team) => team.homeAway === "home");
      const away = competitors.find((team) => team.homeAway === "away");
      if (!home?.team?.name || !away?.team?.name) return [];
      const homeStats = findTeamStats(home.team.displayName || home.team.name, standings);
      const awayStats = findTeamStats(away.team.displayName || away.team.name, standings);
      const homeAttack = homeStats ? homeStats.scored / averageScored : 1;
      const homeDefense = homeStats ? homeStats.conceded / averageConceded : 1;
      const awayAttack = awayStats ? awayStats.scored / averageScored : 1;
      const awayDefense = awayStats ? awayStats.conceded / averageConceded : 1;
      const homeXg = Math.max(0.25, homeAttack * awayDefense * averageScored * 1.08);
      const awayXg = Math.max(0.25, awayAttack * homeDefense * averageScored * 0.92);
      return [{
        home: home.team.displayName || home.team.name,
        away: away.team.displayName || away.team.name,
        league: leagueName,
        kickoff: event.date ? new Date(event.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Time TBA",
        homeXg,
        awayXg,
      }];
    });

    const apiKey = byId("oddsApiKeyInput").value.trim();
    if (apiKey) {
      const url = new URL(`https://api.the-odds-api.com/v4/sports/${league.odds}/odds/`);
      url.search = new URLSearchParams({
        apiKey,
        regions: "us,uk,eu",
        markets: "h2h,totals",
        oddsFormat: "decimal",
        dateFormat: "iso",
      }).toString();
      try {
        state.odds = parseOdds(await fetchJson(url));
      } catch (error) {
        showMessage(`Fixtures loaded, but odds could not be fetched: ${error.message}`, "error");
      }
    } else {
      showMessage("Fixtures loaded. Enter your own Odds API key to compare bookmaker prices.", "info");
    }
    render();
  } catch (error) {
    status.textContent = "Could not load fixtures";
    showMessage(`Could not load match data: ${error.message}. Check your connection and try again.`, "error");
  } finally {
    button.disabled = false;
    spinner.classList.add("hidden");
  }
}

byId("matchDateInput").value = localDateString();
byId("runModelBtn").addEventListener("click", loadFixtures);
byId("kellySlider").addEventListener("input", (event) => {
  byId("kellyValLabel").textContent = `${Number(event.target.value).toFixed(2)}x`;
  if (state.fixtures.length) render();
});
byId("edgeSlider").addEventListener("input", (event) => {
  byId("edgeValLabel").textContent = `${Number(event.target.value).toFixed(1)}%`;
  if (state.fixtures.length) render();
});
byId("modeEvBtn").addEventListener("click", () => {
  state.mode = "ev";
  byId("modeEvBtn").classList.add("selected");
  byId("modeAllBtn").classList.remove("selected");
  if (state.fixtures.length) render();
});
byId("modeAllBtn").addEventListener("click", () => {
  state.mode = "all";
  byId("modeAllBtn").classList.add("selected");
  byId("modeEvBtn").classList.remove("selected");
  if (state.fixtures.length) render();
});
document.querySelectorAll(".section-btn").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".section-btn").forEach((item) => item.classList.toggle("selected", item === button));
    document.querySelectorAll(".panel").forEach((panel) => panel.classList.toggle("hidden", panel.id !== `panel-${button.dataset.panel}`));
  });
});
