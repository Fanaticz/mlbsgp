// Each league's team code (and the other codes books use for it) -> its name, the way DraftKings writes it: "GS Warriors".
// One table for the Discord slip picture (novigAlerts.js) and the pages, which write a game's teams small beside its
// codes: "NYK @ CHA" then "NY Knicks @ CHA Hornets" (utils/fmt.js gameFull, teamLegs; Max, 12-9: "do the same for all games").
(function () {
var TEAM_FULL = {
  nba: { 'ATL': 'ATL Hawks', 'BKN BRK': 'BKN Nets', 'BOS': 'BOS Celtics', 'CHA CHO': 'CHA Hornets', 'CHI': 'CHI Bulls',
         'CLE': 'CLE Cavaliers', 'DAL': 'DAL Mavericks', 'DEN': 'DEN Nuggets', 'DET': 'DET Pistons', 'GSW GS': 'GS Warriors',
         'HOU': 'HOU Rockets', 'IND': 'IND Pacers', 'LAC': 'LA Clippers', 'LAL': 'LA Lakers', 'MEM': 'MEM Grizzlies',
         'MIA': 'MIA Heat', 'MIL': 'MIL Bucks', 'MIN': 'MIN Timberwolves', 'NOP NO NOR': 'NO Pelicans', 'NYK NY': 'NY Knicks',
         'OKC': 'OKC Thunder', 'ORL': 'ORL Magic', 'PHI': 'PHI 76ers', 'PHX PHO': 'PHO Suns', 'POR': 'POR Trail Blazers',
         'SAS SA': 'SA Spurs', 'SAC': 'SAC Kings', 'TOR': 'TOR Raptors', 'UTA UTAH': 'UTA Jazz', 'WAS WSH': 'WAS Wizards' },
  nfl: { 'ARI': 'ARI Cardinals', 'ATL': 'ATL Falcons', 'BAL': 'BAL Ravens', 'BUF': 'BUF Bills', 'CAR': 'CAR Panthers',
         'CHI': 'CHI Bears', 'CIN': 'CIN Bengals', 'CLE': 'CLE Browns', 'DAL': 'DAL Cowboys', 'DEN': 'DEN Broncos',
         'DET': 'DET Lions', 'GB GNB': 'GB Packers', 'HOU': 'HOU Texans', 'IND': 'IND Colts', 'JAX JAC': 'JAX Jaguars',
         'KC KAN': 'KC Chiefs', 'LV LVR OAK': 'LV Raiders', 'LAC': 'LA Chargers', 'LAR LA': 'LA Rams', 'MIA': 'MIA Dolphins',
         'MIN': 'MIN Vikings', 'NE NWE': 'NE Patriots', 'NO NOR': 'NO Saints', 'NYG': 'NY Giants', 'NYJ': 'NY Jets',
         'PHI': 'PHI Eagles', 'PIT': 'PIT Steelers', 'SF SFO': 'SF 49ers', 'SEA': 'SEA Seahawks', 'TB TAM': 'TB Buccaneers',
         'TEN': 'TEN Titans', 'WAS WSH': 'WAS Commanders' },
  nhl: { 'ANA': 'ANA Ducks', 'BOS': 'BOS Bruins', 'BUF': 'BUF Sabres', 'CGY': 'CGY Flames', 'CAR': 'CAR Hurricanes',
         'CHI': 'CHI Blackhawks', 'COL': 'COL Avalanche', 'CBJ CLS': 'CBJ Blue Jackets', 'DAL': 'DAL Stars', 'DET': 'DET Red Wings',
         'EDM': 'EDM Oilers', 'FLA': 'FLA Panthers', 'LAK LA': 'LA Kings', 'MIN': 'MIN Wild', 'MTL MON': 'MTL Canadiens',
         'NSH NAS': 'NSH Predators', 'NJD NJ': 'NJ Devils', 'NYI': 'NY Islanders', 'NYR': 'NY Rangers', 'OTT': 'OTT Senators',
         'PHI': 'PHI Flyers', 'PIT': 'PIT Penguins', 'SJS SJ': 'SJ Sharks', 'SEA': 'SEA Kraken', 'STL': 'STL Blues',
         'TBL TB': 'TB Lightning', 'TOR': 'TOR Maple Leafs', 'UTA UTAH': 'UTA Mammoth', 'VAN': 'VAN Canucks',
         'VGK VEG': 'VGK Golden Knights', 'WSH WAS': 'WSH Capitals', 'WPG WIN': 'WPG Jets' },
};
  if (typeof module !== "undefined" && module.exports) module.exports = TEAM_FULL; else window.TEAM_FULL = TEAM_FULL;
})();
