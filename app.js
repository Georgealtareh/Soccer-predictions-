const predictions = [
  { league: "Premier League", teamA: "Arsenal", teamB: "Brighton", kickoff: "20:00", pick: "Arsenal", market: "Home win", confidence: 68 },
  { league: "La Liga", teamA: "Barcelona", teamB: "Sevilla", kickoff: "21:00", pick: "Barcelona", market: "Home win", confidence: 74 },
  { league: "Serie A", teamA: "Inter", teamB: "Torino", kickoff: "20:45", pick: "Inter", market: "Home win", confidence: 71 },
  { league: "Bundesliga", teamA: "Bayern", teamB: "Mainz", kickoff: "19:30", pick: "Bayern", market: "Home win", confidence: 79 },
];

const container = document.querySelector("#predictions");
const leagueSelect = document.querySelector("#league");

function render() {
  const selectedLeague = leagueSelect.value;
  const matches = selectedLeague === "All leagues"
    ? predictions
    : predictions.filter((match) => match.league === selectedLeague);

  container.innerHTML = matches.map((match) => `
    <article class="match">
      <div class="league">${match.league}</div>
      <div class="teams">
        <div class="team">${match.teamA}</div>
        <div class="kickoff">${match.kickoff}</div>
        <div class="team">${match.teamB}</div>
      </div>
      <div class="prediction">
        <div>
          <strong>${match.pick}</strong>
          <span>${match.market}</span>
        </div>
        <div class="confidence">${match.confidence}%</div>
      </div>
    </article>
  `).join("");
}

leagueSelect.addEventListener("change", render);
render();
