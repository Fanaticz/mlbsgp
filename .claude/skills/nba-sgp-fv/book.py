"""What a book must supply to the shared slip builders (12-8). The builders (builds.py's *_candidates, nfl_legs,
pick_leg, dd_tens, nba_unders ...; in scan_kalshi.py until later on 12-8) were written for Kalshi. Polymarket
(scan_polymarket.py) and ProphetX (scan_prophetx.py) run the same builders on their own markets: each hands scan_kalshi
one Book (scan_kalshi.use), and the builders read every book-dependent read and value off the current one
(scan_kalshi.BOOK, which use() also puts in builds.BOOK). Before this they
overwrote scan_kalshi's module globals of the same names, one assignment at a time.

A Book holds only the hooks its book changes. A hook it does not set is Kalshi's own, read off scan_kalshi's module
global of the same purpose at the moment it is asked for, not at import (KALSHI, the default, sets none). So a check
script that puts a stand-in on scan_kalshi.kalshi_props, scan_kalshi.BOOK_OF_EV, ... still reaches the builders,
as it did when the builders read those globals."""

# field: (scan_kalshi's own name for Kalshi's value, what the hook is and which builders ask for it)
HOOKS = {
    "kalshi_props": ("kalshi_props", "(before, series) -> {normalised player name: {name, team, starts, game, stats: "
                     "{stat: [milestone]}}}: the book's player props. nfl_legs (the NFL boards), candidates (NBA), "
                     "stock_candidates, nhl_candidates, nhlline_candidates, nbaline_candidates."),
    "nhl_kalshi_teams": ("nhl_kalshi_teams", "(game, codes) -> (team, team) or None: a game's two sides off its "
                         "skaters' codes. nhl_candidates."),
    "nfl_game_rows": ("nfl_game_rows", "(a, series_map=None, codes=None) -> {game: {starts, kind: [row]}}: the book's "
                      "NFL game lines. nfl_games (nflline_candidates, nfltri_candidates), nhl_games."),
    "nfl_on_team": ("nfl_on_team", "(p, info) -> bool: is the player still on the team the data has him on, by the "
                    "book's prop. nfl_candidates, nflline_candidates, nfltri_candidates."),
    "nba_game_rows": ("nba_game_rows", "(a) -> nfl_game_rows' shape: the book's NBA game lines. nbagame_candidates, "
                      "nbaline_candidates."),
    "cbb_games": ("cbb_games", "(a) -> {game: ...}: the book's college basketball spreads and totals. cbb_candidates."),
    "cbb_lines": ("cbb_lines", "None, or (a) -> cfb_games' shape: the book's college basketball moneylines, spreads, "
                  "totals, team totals and first halves, for the Novig CBB board's team-total, first-half and moneyline "
                  "slips beside cbb_candidates' own spread + total (12-8). Polymarket's is None: its CBB slips stay "
                  "spread + total. cbb_candidates."),
    "cfb_games": ("cfb_games", "(a) -> {game: ...}: the book's college football (or, on ProphetX's cbb board, college "
                  "basketball) lines. cfb_candidates."),
    "nfl_q1_rows": ("nfl_q1_rows", "(a) -> {game: {kind: {key: row}}}: the book's NFL quarter and half markets. "
                    "nflq1_candidates."),
    "nfl_q1_other": ("nfl_q1_other", "(a) -> the same shape: the other exchange's quarter and half markets, a second "
                     "read of each leg. nflq1_candidates."),
    "nfl_q1_books": ("NFL_Q1_BOOKS", "(this book, the other exchange): each quarter or half leg's src. q1_price "
                     "(nflq1_candidates)."),
    "stock_other": ("STOCK_OTHER", "None, or (before) -> kalshi_props' shape: another exchange's steals and blocks "
                    "books, for a milestone with no tight book of its own. stock_candidates."),
    "dd_other": ("DD_OTHER", "None, or (before) -> kalshi_props' shape: another exchange's double-double markets, "
                 "the 10+ lines are held to. candidates (--ddm, dd_setup)."),
    "prop_team": ("PROP_TEAM", "(team) -> the team in the game lines' code: a prop's team as nba_game_rows names it. "
                  "nbaline_candidates."),
    "book_of_ev": ("BOOK_OF_EV", "\"kalshi\" / \"polymarket\": the exchange a milestone with no \"book\" of its own is "
                   "(pick_leg, dd_tens, stock_candidates), Unders' book (nba_unders), the NBA scan's own record of what "
                   "slips paid (main: nba_queue, nba_builds.save_ev) and the speed file (_speed_file)."),
}


class Book:
    """One book's hooks for the shared builders: name ("kalshi", "polymarket", "prophetx") and any of HOOKS as
    keywords. A hook left out is Kalshi's: read, when it is asked for, off the scan_kalshi module the book was put in
    use on (scan_kalshi.use binds it there with at(); that is __main__ when scan_kalshi.py is the script run)."""

    def __init__(self, name, **hooks):
        unknown = sorted(set(hooks) - set(HOOKS))
        if unknown:
            raise TypeError(f"Book: no hook named {', '.join(unknown)} (book.HOOKS)")
        self.name = name
        self.hooks = hooks
        self.home = None

    def at(self, module):
        """The same book, its left-out hooks read off `module` (scan_kalshi's own)."""
        b = Book(self.name, **self.hooks)
        b.home = module
        return b

    def __getattr__(self, field):
        # (only for what the instance doesn't hold itself: the hooks)
        if field not in HOOKS:
            raise AttributeError(field)
        d = self.__dict__
        if field in d.get("hooks", {}):
            return d["hooks"][field]
        if d.get("home") is None:
            raise AttributeError(f"{field}: this Book was not put in use (scan_kalshi.use)")
        return getattr(d["home"], HOOKS[field][0])

    def __repr__(self):
        own = ", ".join(sorted(self.hooks)) or "every hook Kalshi's own"
        return f"Book({self.name!r}, {own})"


KALSHI = Book("kalshi")   # Kalshi's board, the default: every hook scan_kalshi's own


# Novig's board (scan.py), 12-8. The one-builder-a-kind builders (builds.nfl_pairs, nfl_stacks, nfl_versus,
# nfl_prop_lines, nfl_three, nhl_game_pairs, nhl_skater_lines, nba_star_lines, nba_top_two, nba_game_shapes,
# stock_pairs, stock_trios) are handed each book's legs and its slip, and read the book's rules (rules.py) by its name.
# Novig hands them its own: legs off its catalog (novig.ladder's main lines, its game-line markets), rows in its
# board's shape. It sets none of HOOKS: each hook is an exchange's market read that the milestone builders
# (candidates, nfl_legs, nhl_candidates ...) ask for, and Novig's board does not run those (scan.py reads its own
# catalog). It is never put in use with scan_kalshi.use.
NOVIG = Book("novig")

