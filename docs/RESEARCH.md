# Research log

The main pricing and modelling questions this tool has already studied: what was found, on how much data, and whether
it is in use. **Look here before studying a question, and before changing a number that came from one.** Not every small
one is here, so grep `CHANGES.md` too.

- The findings are copied from `CHANGES.md`, where the whole story is, or read off the live app where it says so. "Where" gives the entry's date and part of its
  title: grep for the title. Entries from 11-01 to 12-03 are often a `###` under the day.
- Where a later entry changed an earlier finding, the later one is given and the earlier one named.
- "Weak" means a small sample, or a range that includes zero. Do not price off one.
- To add a row: put it under its heading, one line, with the sample, the dates and the script. If it changes a row, edit
  that row and say what it said before. Say "not tested" where it was not. Copy numbers from the source.
- r is the correlation the copula uses. "One error" is one standard error. "Yes" in "In use?" is as of 12-24.

## Legs' fair value

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| Should Pinnacle or the sportsbooks be in a leg's fair? | No, by Max's choice, not by a test: exchanges alone, but for soccer, tennis and thin college lines. A 60 / 40 blend was in before. | No results test either way. | Yes | 12-9 "NBA game lines: the exchanges alone", "one fair-value rule", "cleanup 6" |
| Should ProphetX's own book be in a leg's fair? | Yes, by Max's choice (12-24), off its live book by the same rule. Out from 12-5 to 12-24, when it was read off a minute-old list with no size. | Not tested against results. The book study (`/api/book-study`) keeps each leg's counted books. | Yes | 12-24 "ProphetX in every fair"; `px_live.py` |
| College game lines: the sportsbooks' no-vig price where the exchanges are thin? | It counts as one more book while no exchange book is deep. | Not fitted: no result has been graded with and without it. | Yes | 12-17 "college game lines: the sportsbooks' price"; `book_fv.py` |
| The top of the book or $1,000 of it? | $1,000 of each side, within 15c of the best. Orders far out had made one leg +37.7% EV. | Two legs by hand: Joe 3+ went 63.3% to 61.0%; Embiid's Under 0.519 to 0.858 once the far orders were left out. | Yes, then narrowed 12-22 | 12-10 "a leg priced off $1,000", "far orders left out"; `depth.py` |
| How far down the book should the price come from? | Only levels within 3c of the best (`LEG_DEPTH_NEAR`). The 15c walk pulled NBA Overs down about 1.4c, so most +EV plays were Unders. | Seen in the prices. Not checked against results. | Yes | 12-22 "the 3c walk" |
| Does the depth walked (top, $250, $500, $1,000) change how well the fair predicts? | No difference in log loss. | 10,203 game-line legs, read 12-23. Props not tested. The study keeps 14 days. | No change made | 12-19 "the depth study"; `depth_study` table |
| What is Novig's size in? | Cents, not dollars. Every Novig book had been counted 100 times too deep. | 683 tight NBA prop books: 606 counted as deep before, 4 after. The unit is off one market against Novig's own page and its docs. | Yes | 12-17 "Novig's size is in cents" |
| How wide may a tight book be? | 5c on every book (Novig was 4c). Max's pick, not fitted. | None. | Yes | 12-9 "Novig's book prices a leg up to 5 cents wide" |
| Does a prop's 5 to 8c book beside a deep tight one count? | Yes, by its size and width (`PROP_NEAR_SPREAD`). | 69 of 2,048 NFL legs change. Not measured against results. | Yes | 12-20 "a prop's 5 to 8c book beside a tight one" |
| A thin NBA alt total: read it off the main line? | Yes: the main line's curve is one more book, normal, sd 17.8 for the game and 11.3 for a team. | 4,308 games. | Yes, NBA full-game totals and team totals only | 12-15 "a thin NBA alt total weighed" |
| College rungs Novig does not list: can they be priced off the ones it does? | Yes, along a normal curve, at most 8 points away. Margin sd 11.0 to a 15-point spread, 15.0 at 35 or more; total 16.0. | 18,948 college basketball games. | Yes | 12-9 "Kalshi's college ladder" |
| FanDuel's price as a cap on a moved leg? | Taken out (Max). | It had cut 230 of 1,106 moved legs, by a median 7%. Which was nearer the results was not tested. | No | 12-9 "FanDuel's cap on a moved leg" |
| Novig voids a two-way first-half moneyline on a tied half. What is it worth in college? | Counted in the fair. A +14.9% slip becomes about +10%. | Halves tied: football 6.3% of 8,035 games, basketball 3.7%. | Yes, Novig only | 12-15 "a tied first half" |
| The same in the NBA and NFL? | Counted. About a point of EV on an NBA slip, more on an NFL one. | Halves tied: NBA 3.3% of 4,314 games, NFL 7.4% of 2,969. That a prop hits as often in a tied half is not measured. | Yes, Novig only | 12-15 "Novig's tied-half void on the NBA's and NFL's" |
| A back's r: by his season average or today's line? | Today's attempts or yards line. The spreads used to turn a line into a role are guesses. | No held-out test. | Yes | 12-7 "NFL: a back's r goes by today's attempts" |

## r: same player

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| NBA points + rebounds: does minutes alone set the prior? | No. Rebounds are added: minutes alone was 3.8 points short on bigs at 20 to 28 minutes. | Held-out seasons. That day's wider refit: both Overs at the median hit 29.6% against 29.6% predicted (28.9% before). | Yes | 11-01 "NBA PTS·REB: the role prior adds rebound volume"; `nba_fetch_correlations.py` |
| Does points with rebounds or assists change with where the points line sits? | Yes: +0.03 to +0.04 where the points Under is a 10 to 30% shot, 0.02 to 0.03 less where it is 70 to 90%. | `nba_pts_tail_study.py`, box scores. | Yes | 12-8 "the r of points with rebounds or assists moves" |
| Does points with threes change with where the lines sit? | Yes. r moves by 0.11 x (points Over chance - 0.5) - 0.16 x (threes Over chance - 0.5). With the points line at 35 to 65%, threes at 13 to 30% hit with it 1.04 to 1.05 of the price without this, 1.02 to 1.03 with it. | 31,970 player-games, 2024-25 on, box scores against stand-in lines, each half tested on the other's fit (z 6.7); again with a second script (z 6). At 30 to 70% legs alone the gain is small. Not tried on settled slips. | Yes, two legs only | 12-29 "20 reviews of the NBA r's"; `price.THREES_TILT` |
| Are the other NBA r's right? | Mostly: points + assists, the rebounds, assists and threes pairs, steals and blocks, double-doubles, three legs, combined stats, best player + spread and the game lines came out within their error. Leads, not acted on: points + rebounds 0.01 to 0.03 high (clear this season only); passer + scorer low (0.18 and 0.16 for 0.12 and 0.08, 41 pairs); Teammates split's rebounds hit 0.95 of the price; Assists vs points' one-error margin costs 3.6%. | 20 reviews on 94,691 player-games, 2023-24 to 12-26, stand-in lines. | No change | 12-29 "20 reviews of the NBA r's" |
| Should the r's minutes be tonight's instead of his last 15 games'? (Max, 12-28: "How do you adjust for minutes? A player might be starting but normally doesn't") | Yes when they are up, no when they are down. By the rule as built (his points and rebounds main lines over his last 15 averages): 4+ minutes up, both Overs hit 0.973 of our price, r 0.05 too high; with tonight's minutes 1.004. All slips 0.989 and 0.997. By pair at 4+ up, after: points + assists and rebounds + assists within 0.02, points + rebounds 0.03 too low. 4+ fewer: 1.001 as it was, 0.980 with them. Under 4 up, no clear gain: 0.986 and 0.993, but the pairs it would drop under the r 0.20 floor had hit 1.009. | 34,160 player-games, 2024-25 on, box scores against stand-in lines that know who starts and who is out; the same in 2025 and 2026, no gap to fix in 2027 so far (261 games). The gap is about 3 errors; the fit itself gains 0.4 to 1.6 a pair, so the direction is surer than the size. | Yes, 4+ minutes up only | 12-29 "tonight's minutes" |
| Are his minutes better read off his season's points a minute than his last 15 games'? (Max, 12-28: "Couldn't we calc his PPM for the full year") | Mixed half and half, with rebounds a minute beside points: yes. Average miss in minutes on two sets of stand-in lines: last 15 games' 4.43 and 4.52, season's points alone 4.74 and 4.56, the mix 4.42 and 4.35 (first 15 games of a season 4.52 and 4.41, last 15 alone 4.53 and 4.51). On the second set the whole move took the r too low (flagged slips 0.989 to 1.020 of the price); half the move with the mix 0.975 to 0.989 and 0.983 to 0.996. | 34,148 player-games, 2024-25 on. The first set's lines are made from his recent rates, the second's from the blend of recent and season rates that best says his points and rebounds at his real minutes. The fit gains 2.5 and 1.3 errors (the whole move 1.4 and -0.7). | Yes | 12-29 "his season's rates too" |
| Why does a same-player r fall with minutes? | It is mostly his minutes swinging. Points + rebounds r at 15 to 20 / 24 to 28 / 32+ minutes a game: 0.44 / 0.31 / 0.21; with the night's minutes held the same 0.08 / 0.08 / 0.08. His minutes swing by 43% / 24% / 15% of their average. | 1,039 player-seasons of 30+ games, 2023-24 to 12-26. | - | 12-29 |
| One player's Under with his own Over? | Worse than unrelated for nearly everyone: points / assists -0.12, points / rebounds -0.21, rebounds / assists -0.16. | 4,272 games, 349 players. 1 to 4% of players reach r 0.15 the other way. | Only as Assists vs points | 12-7 "Kalshi NBA: second milestones back"; `nba_combo_r.py` |
| One player's Under + Under? | The same r as his Overs: points + threes +0.61, points + rebounds +0.21, rebounds + assists +0.16, points + assists +0.12. | 4,272 games. Novig refuses the pair. | Yes, other books | 12-7 "Kalshi NBA: second milestones back", "NBA player props: Unders" |
| NFL catches, yards and touchdowns: a player's own r? | No, shrink to his position. The own r predicts worse for every pair (receivers' yards with TD: 0.227 against 0.126). | Game logs, error on held-out games. | Yes | 11-01 "NFL tab: receptions, receiving yards and TD"; `nfl_fetch_correlations.py` |
| NFL: a back's catches with his own TD, by role? | Yes. By the share of his targets and carries that are targets: yards + TD 0.14 under 15%, 0.17 at 15 to 25%, 0.30 over; receptions + TD 0.13, 0.10, 0.22. One r (0.26, off backs with 3+ targets a game) was too high for a runner. | 2,386 to 3,231 games a row, each about ± 0.03. | Yes, at today's lines | 12-27 "NFL: a back's catches with his TD"; `nfl_stack_correlations.own_role`, `scan.back_td_r` |
| NFL: a player's longest catch with his catches and yards? | Falls with his catches and as the lines get harder. At even-money lines, receivers at 2 to 3 / 3 to 4 / 4 to 5 / 5 to 6 / 6+ catches: with catches 0.58 / 0.47 / 0.39 / 0.31 / 0.27, with yards 0.91 / 0.86 / 0.79 / 0.77 / 0.74. All three Over: 0.98 of what those r's say. | 11 seasons, 25,954 player-games; receivers' r's in 2016 to 2019, 2020 to 2023 and 2024 to 2026 mostly within 0.05 of each other (widest at 6+ catches with catches: 0.29, 0.33, 0.11). | Yes, on Novig, Kalshi and Polymarket | 12-29 "NFL: longest reception"; `nfl_longest_correlations.py` |
| NFL: does the longest-catch r change with the type of receiver (deep threat or short)? | Hardly, once his targets are the same. Season average depth of target, shortest / middle / deepest third at the median line, 3 to 5, 5 to 7 and 7+ targets: with catches 0.63 / 0.62 / 0.58, 0.43 / 0.48 / 0.45, 0.33 / 0.32 / 0.34; with yards 0.92 / 0.91 / 0.93, 0.80 / 0.86 / 0.85, 0.76 / 0.77 / 0.78. The one gap, short receivers at 5 to 7 targets with yards, is about 3% of the price and gone at harder lines. Yards a catch says the same. | Receivers' seasons 2016 to 2026, thirds of about 1,600 to 1,900 games, each fit good to 0.01 to 0.04. | No: volume and the lines only | 12-29, asked by Max |
| NFL: his targets or his catches for the longest-catch r? | Catches. Receivers with the same catches have the same r however often they are thrown to (every gap within about 0.05, most within 0.02); with the same targets, the ones who catch more have a lower one (5 to 7 targets: 0.39 against 0.52 with catches, 0.80 against 0.87 with yards). And his catches line says what he is expected to catch tonight, with who is out in it. | 17,000 receivers' games, 2016 to 2026 | Yes: `scan.catches_today`, off the leg's own fair | 12-29 (Max: "should we use catches FV? Targets can move around based on injuries") |
| NFL quarterback's own pairs? | Attempts + completions +0.88, completions + yards +0.76, attempts + yards +0.67, yards + TDs +0.43. | 28 quarterbacks, 993 games. | Yes | 11-11 "NFL: quarterbacks in the correlation data" |
| NFL interceptions? | With attempts +0.25, completions +0.12, yards 0.00, TDs -0.19; 1+ with his team covering -0.37, winning -0.40. | 62 quarterbacks. | Yes, asked from r 0.15 | 12-7 "NFL: QB interceptions on every board" |
| NHL skater's goal with his shots? | 0.41 for forwards, 0.34 for defence. The spread between skaters is noise. | 46,000 skater-games, within 0 to 5%. | No: shots are out of the builds (12-8) | 11-12 "Novig Scan: NHL tab" |
| A prop with a game line: tonight's points line or his season average? | His season average. A line of 14.5 on a 10 to 15 point scorer does not make him a 15 to 20 point scorer. | 5,303 games: +0.21 at his own line, +0.22 at 14.5, +0.21 when hot (823 games). The next group is +0.28. | Yes | 12-22 "a prop with a game line"; `nba_role_check.py` |

## r: teammates

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| NBA: two top scorers' points? | About zero. It was +0.02 on the first count and +0.01 on the second. | 6,578 team-games. | Priced at -0.05 on the main boards, a margin Max chose 11-18, not a measurement | 11-16 "NBA teammates' points, Over + Over", 11-28 "every stat pairing", 11-18 "priced at r -0.05" |
| NBA: every other pair of stats among the top four scorers? | Nothing to add. Rebounds with rebounds is 0.00 (+0.006 ± 0.006). Points with the other's assists +0.05 to +0.07 is the largest. | 1,516 games by 11-28, each ± 0.01. 32,590 pair-games for the rebounds (11-24). | No | 11-28 "NBA teammates, every stat pairing", 11-24 "NBA teammates' assists and rebounds"; `nba_mate_research.py` |
| NBA: one player's assists with the scorer he feeds? | +0.12 ± 0.035 for pairs with 2 or more such assists a game, +0.08 ± 0.015 at 1 to 2. The +0.18 first reported that day was too high. | 707 pair-games at 2 or more. | Only its Unders on Kalshi are asked: 18 of 259 at +3%, Overs 4 of 165 | 12-7 "NBA build: Passer + scorer", 12-16 "a known loser asked one pass in three" |
| NBA: does a pair's own history say anything? | Very little. It is shrunk hard to the league's r. | 11-24: odd against even games -0.07 to +0.07 on 150 to 190 pairs. 12-15: -0.05 to +0.10. | Shrunk, 150 games | 11-24 "teammates' assists and rebounds, measured again", 12-15 "Teammate correlations this season" |
| NBA: assists with a teammate's points, by the two players' size? | It moves: +0.010 for a low passer with a 20+ scorer, +0.107 for 2 to 3.5 assists with a 13 to 20 point scorer. All pairs +0.064. | 5,404 and 8,200 pair-games. The block edges were picked, not fitted. | Wide scan only | 12-17 "the wide scan: the league's r by blocks" |
| Murray and Jokic's four-leg usage swap? | All four legs hit in 11 of 82 games, 4.9% as unrelated legs. The mirror hit 9 against 6.6%. | 82 games of one pair: weak. Shrunk. | Yes, Novig | 12-15 "Usage swap: Murray and Jokic's", "Usage swap the other way too" |
| NBA: two opponents? | Points + points +0.05, rebounds + rebounds +0.07, the rest under 0.03. | 4,272 games. | No | 12-7 "Kalshi NBA: second milestones back" |
| NFL: two teammates who are not the quarterback? | About zero. Receivers' yards -0.10 to +0.04; the lead back with the second back +0.19 ± 0.04. | Ten seasons; 1,257 games for the backs. Novig, 347 quotes: medians -4% to -13%. | Yes, on Novig: its price runs -0.30 to +0.24 slip to slip and 12 of 14 slips at +3% held on a re-ask | 11-28 "Novig NFL: two teammates who are not the QB"; `nfl_mate_correlations.py` |
| NFL quarterback with his receiver: is the r fitted right? | It was not. Pairs with a touchdown came out about 0.1 too high; a true 0.45 was returned as 0.55. | Simulation. | Fixed | 11-22 "NFL role r's with a touchdown leg" |
| NFL: a quarterback's TDs with the other one's attempts? | 2+ TDs +0.164 (se 0.030). With the other's yards -0.026, not asked. | 4,348 games. | Yes | 12-7 "NFL: a QB's passing TDs with the other team's" |
| NHL teammates: what sets their r? | The share of ice time together, about 0.60 times it. Total ice time adds nothing. | R² 0.212 with and without. Not tested out of sample. | Yes | 12-5 "NHL teammates: the r by how much a pair plays together" |
| NHL: tonight's listed lines or ice time so far? | The listed line moves the share. One line and one power play played 83% together where 79% was priced; power play only 23% where it was 38%. | 1,178 pairs, 1,107 matched. | Yes | 12-18 "NHL linemates' ice time off the lines study" |
| NHL: is a new line as related as an old one? | Yes. Points + points +0.49 in the first game, +0.52 after one or two, +0.54 after 11 or more. | 1,635 games. | Yes, Novig | 12-22 "NHL teammates on Novig: tonight's line decides" |
| NHL: does a linemate pair's own past r say anything? | Not for two forwards who play together. Pairs under 0.25 over their first 30 games hit 0.996 to 1.031 of the price after, those over it 1.014 to 1.028. | Shift charts and game logs. | Yes: `nhl_own` is not asked of them | 12-29 "20 reviews of the NHL and college basketball r's" |

## r: game lines

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| NBA: a prop with the spread, does the fit hold on seasons it has not seen? | Yes, a bit high at the top, so it is priced one standard error down. | At r 0.42 and up 30.5% hit against 31.5% fitted, 30.3% less one error, 23.6% unrelated (3,113 player-games). | Yes | 11-13 "NBA Team: the prop + spread correlations checked"; `nba_line_correlations.py` |
| NBA: a star's Over against his own team covering? | Only on a favourite of 11 or more. At 11 to 14 points 28.8% hit (24.2% unrelated); at 8 to 11, 26.9% against 26.6%, nothing there. | 1,692 player-games in the held-out group. | Yes | 11-13 "NBA Team: the prop + spread correlations checked" |
| NBA: r by size of spread? | One number. No curve, line or set of bands beat it on held-out seasons. | 4,133 games. | Yes | 11-17 "CBB correlations follow a curve" |
| College basketball: r by size of spread? | A smooth curve, not bands: nine bands predicted worse than one number on six of seven shapes. Both team totals Under is +0.37 to a 10-point spread, +0.20 at 35. | Each season held out in turn. Used where the change is over three standard errors. | Yes | 11-17 "CBB correlations follow a curve"; `cbb_line_correlations.py` |
| College basketball: the first-half spread with the total, by spread? | +0.04 at a spread of 0 down to -0.10 at 28. Split at Max's ask. | z 2.84, just under the usual 3. About 1,740 games past 20. | Yes | 12-22 "the 1H spread + total slips' r" |
| College basketball: are the team total r's right? | 0.01 too high: games landing on a worked-out whole-number line were left out. | 18,600 games. | Yes | 12-29 "20 reviews of the NHL and college basketball r's" |
| College basketball: the underdog to win with his team total? | 0.60, not 0.55, once read inside bands of the spread to 20. | Hit 1.029 of the old price, 0.999 of the new; four seasons 0.98 to 1.02. | Yes | 12-29 "20 reviews of the NHL and college basketball r's" |
| Can college football borrow college basketball's r? | No. Both team totals Under is +0.04 (basketball +0.35); favourite covers + Over +0.12 (basketball -0.03). | 8,035 football games. | Own r in use | 12-15 "CFB's measured correlations are in" |
| College football: first-half lines with full-game team totals? | First-half spread with a game team total +0.454 and +0.562. First-half team totals +0.39 to +0.82 with the lines that share them. | 7,940 games for the spread; 7,500 to 8,000 for the team totals. | Yes | 12-21 "Novig CFB: a team's first-half spread", 12-17 "CFB first-half team totals" |
| NBA: first-half team totals? | With the game team total +0.68, the first-half total +0.73, the game total +0.51. The two teams' own +0.07. | 4,300 games. | Yes | 12-17 "NBA first-half team totals" |
| NBA: quarter and half winners and totals? | 1Q win + moneyline +0.40, 1H win + moneyline +0.64, 1Q Over + game Over +0.46, 1Q Over + 1H Over +0.69. | 4,280 games. | Yes | 12-8 "NBA first quarter and first half winners" |
| NFL: first quarter with the first touchdown? | +0.797 (se 0.014), 0.73 to 0.85 by spread. | 2,953 games. | Yes | 12-7 "NFL: first quarter + first touchdown"; `nfl_q1_td_correlations.py` |
| NFL: a quarterback's attempts with his team covering? | -0.44 on a favourite of 3.5+, -0.39 within a field goal, -0.15 on an underdog of 3.5+. | Ten seasons, each about ± 0.08. | Yes | 11-13 "NFL: spread and moneyline correlations" |
| NHL: game lines? | Winner + Over 5.5 -0.00; -1.5 + Over +0.17; team total + Over +0.61; team total + winner +0.78. | 1,788 games. | Yes | 12-7 "NHL game lines: correlations" |
| NHL: should a win and a team total be read with each team's season taken out? | No. That made their r 0.02 to 0.07 low. Priced so, they hit 1.010 to 1.024 of the price; without it 0.997 to 1.001. | Real games, and three made-up leagues where the answer is known. | Yes, winner and puck lines with a team total | 12-29 "20 reviews of the NHL and college basketball r's" |
| College basketball: race to X points? | A score model matches the book: 0.1c off it on average, with a spread of 1.7c. | 18,948 games; 24 race sides. | Yes, power-conference games only | 12-9 "race to X points", 12-10 "Polymarket's race slips" |

## Three legs and more

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| NBA star's three legs: does the three-way joint hold? | A little high: times 0.96. Points + rebounds + assists hit 672 times against 708. | 56 players, three seasons. | Yes (`TRI_FIX`) | 11-21 "Kalshi NBA 3-Leg" |
| NHL: three forwards of one line? | Times 0.96: 494 of 1,755 hit against 515 predicted. | 800 of 5,026 against 832 with a goal in it. Another session's sample said 0.99; the lower is used. | Yes | 12-17 "NHL: three forwards of one line" |
| NFL: quarterback + receiver + a game line? | Times 0.95, measured 11-15. The other three shapes have no cut and none was measured. | Not measured again after the pair r's fell on 11-22, so it now errs careful. | Yes (`STACKLINE_FIX`) | 11-23 "Kalshi NFL 3-Leg", 11-22 "NFL role r's" |
| College basketball triples? | The three-way joint is right: 0.993 to 1.007, 0.998 to 1.004 with the winner, 1.018 to 1.022 with the spread. | 18,600 and 18,700 games. | Yes | 12-12 "three-leg CBB slips", 12-14 "CBB three-leg slips on Novig" |
| College basketball triples with the winner, inside bands of the spread? | The favourite's are low: times 1.02 (total and his team total, Over) and 1.03 (Under, the underdog's team total). The underdog's are right: his win and the total already give his team total. | 18,600 games. | Yes, the favourite's two | 12-29 "20 reviews of the NHL and college basketball r's" |
| College football triples? | 0.989 to 1.023 of the model. | 7,440 to 7,880 games. | Yes | 12-15 "CFB's measured correlations are in" |
| NBA: three game lines off pair r's? | No. They have to be priced on the scores: 14 shapes were then within 0.7 standard errors. | Held-out seasons, 24.5% against 24.9%. | Explored, not on a board | 12-4 "NBA Team: the underdog's team total" |

## Double-doubles

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| A threes or combined-stat leg with a double-double? | Priced as the bet it is, not off one r. One r for every line was too high at high points lines. | 16,370 held-out games (the script's own note). Not fully held out: the pair r's came from the whole file (12-28). With those off the fitting half too, points at his median are 0.95 to 0.96, on the careful side. Points, rebounds, assists and threes legs 0.97 to 1.00 of the real rate, three legs 0.94 to 1.00. | Yes | 11-30 "Kalshi NBA double-doubles"; `nba_dd_research.py` |

## Soccer

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| One lift per favourite, or an r per pair of legs, for result + corners? | An r per pair, scaled by shape. Within 5% of the count at the main lines and one either side. | 19,761 matches, top five leagues. | Yes | 11-16 "soccer priced by measured correlations"; `soccer_corner_correlations.py` |
| Do MLS and Liga MX need their own r? | No sign they differ. Favourites of 70% or more are untested there. | 4,871 MLS and 3,365 Liga MX matches; only 144 and 109 at 70% or more. | Top five's r used | 11-20 "soccer adds MLS and Liga MX" |
| Total corners with goals, or both score with corners? | Unrelated: 0.95 to 1.06. | 19,761 matches. | No | 11-16 "Soccer explored" |

## Tennis

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| Does the score model match real matches? | Yes, or a little under what was counted. Opposite pairs run 0% to -12% under. | 36,435 best-of-three ATP matches. Best of five left out. | Yes | 12-11 "Novig tennis board"; `tennis_model_check.py` |

## Books' prices and execution

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| Kalshi: hide who is asking? | No. Makers quote a sender they can't see worse: 34 slips above fair before, 0 on every hidden pass, 29 once it was off. | About 240 slips a pass, one afternoon (12-4). Clear. | Off; leave `KALSHI_HIDE_ID` unset | 12-4 "Kalshi: hiding who asks turned off again" |
| Ask Novig again to settle a price? | No. The re-ask itself moved it: asked 36 seconds apart a slip went between 7.54x and 6.27x, and 90 seconds apart it mostly held 7.54x. | 18 asks of one slip: weak. | Asked once | 11-20 "each slip is asked once a pass" |
| Does asking Kalshi and seldom betting cost? | Yes: a quote went from 10 tokens to 100. A known loser is asked one pass in three. | 71% of the Kalshi NBA slips were at -5% or worse. | Yes | 12-16 "fewer slips asked a pass", "a known loser asked one pass in three" |
| Which NBA team slips did Novig price loosely? | A prop with the spread at r 0.42 or better: median +4.8%, 35 of 38 above fair. With the team's total: median -6.4%, none at +3%. | Nine games, about 700 quotes, 11-13. One look. | Yes; cut to the top scorer 12-10 | 11-13 "Novig Scan: NBA Team tab", 12-10 "fewer NBA game-line and star + line slips" |
| NBA on Novig: is the line beside priced wrong? | No, the price follows the line to within about 3%. | 65 quotes. College basketball's did not follow it (one game). | NBA no, CBB yes | 11-16 "NBA teammates' points, Over + Over", "CBB slips are asked again" |
| Are NBA bets made early worse? | Some lose a leg to news: 27% of bets 6 hours or more ahead had legs fall against 9% in the last hour. With no news EV 10 hours ahead goes 11.4 to 10.9. | 622 bets. | No: the half stake was tried and taken out | 12-20 "Mate GTD, half stake on an early NBA Over slip" |

## Builds asked or dropped

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| Which builds made almost no plays in 7 days? | Best players + total on Novig (5 of 3,544), Kalshi (29 of 1,352) and Polymarket (1 of 322), ProphetX's combined stats (57 of 3,856). | 7 days of passes, plays at +3%. | Off | 12-10 "builds off where the 7 days showed" |
| Which other sports' builds never paid? | Off: NHL skater + Over (0 of 493), NHL skater's own pairs (0 of 593), saves (1 of 871), Polymarket's NFL 1Q / 1H (3 of 837). | 30 days. A book's prices can change, so this can be looked at again. | Off | 12-15 "every sport's builds with no or one +3% play" |
| Does the copula at a skater's shrunk r give his 1+ goal (or assist) + 2+ points rate? | Yes, a little under: goal + 2+ points 3,895 both hit against 3,801 priced (0.976); assist + 2+ points 5,341 against 5,249 (0.983). Unrelated legs would say 0.38 of the goal slip's. | 588 skaters with 40+ games, 56,720 games, the same games the r's are fitted on (in sample). By his 2+ points rate: 0.95 under 8%, 1.01 over 25%. | Kalshi NHL build `own` | 1-1 "Kalshi NHL: a skater's own goal or assist with 2+ points" |
| NBA game lines on Novig: the far rungs? | 11 of 3,433 at +3%, none at +8%. Eleven shapes went too. | 30 days. | Off | 12-15 "NBA game lines: the shapes and far rungs" |
| Which Kalshi NBA slips never pay? | Off, none at +3%: best player with his favored team's spread (0 of 239), fav wins 1Q + dog team total Under (0 of 237), teammates' points Overs under 3x fair (0 of 111), dog wins 1H + dog moneyline (0 of 100), assists + threes + double-double (0 of 78), three of his own under 4x (0 of 68). Almost never, left on: fav cover + dog team total Under (3 of 817), fav 1Q cover + fav cover (4 of 544), 1Q Under + dog 1H cover (4 of 456), fav wins 1H + Over (2 of 280). | 110 games, 14 days to 12-23, each slip at its last price before the start; 72% of 49,282 were at -5% or worse. The two game shapes had 7 of 387 at any reading in 30 days. | Off on Kalshi | 12-24 "a searched Rescan leaves the losers out"; `nba_builds.never` |
| NHL on Novig? | Two legs from other players: nothing above fair, and one three-leg slip that did not repeat. | 435 two-leg and 306 three-leg slips. | Linemates only | 11-13 "NHL and NHL Lines tabs hidden", 11-16 "NHL looked at again" |
| Women's college basketball? | Too thin: 1 of 73 totals and 9 of 136 spreads were inside 5c. | One look, 12-8. | No | 12-8 "college basketball: team totals" |

## The model against results

| Question | Answer | Evidence | In use? | Where |
| --- | --- | --- | --- | --- |
| Do slips hit as often as we say? | Yes: said 29.9%, hit 30.4%. | 298,874 slips, read 12-23. (This said 60 days: the slips kept start 12-2, so it was three weeks.) Again 12-28: 30.0% said, 30.2% hit, 371,725 slips over 26 days. | - | `calibration.js`, the Model check; read off the live app, not in CHANGES |
| Does our r beat no r? | Yes, clearly (z 16). The week to 12-22 had no r at 23.1% where 29.6% hit. | The same three weeks; 140,469 slips in the week. | Yes | 12-22 "Model check"; `calibration.js versus` |
| Is our r too strong? | No. Every r cut by a fifth does worse in both halves of the days (z -4.9 and -3.4). On the older half r as it is beat every other step from 0 to 1.5 times. | 252,043 settled two-leg slips, 12-3 to 12-23. Three-leg slips can't be replayed. | No change | 12-24 "checks before a deploy"; `scripts/replay.py` |
| Is the book's price worth mixing with ours? | It holds something: the share of ours that fits best is 0.65 ± 0.20 on Novig, 0.73 ± 0.41 on Kalshi. Kalshi's range takes in 1, so that one is weak. | 12-2 to 12-23. The week to 12-22 alone read 67 ± 28 and 63 ± 42 percent. | No: Max declined, 12-23 | 12-22 "Model check"; `calibration.js versus` |
| Do the slips shown at +3% or better pay? | Not shown either way: +6.9% when first shown, +2.8% ± 6.3 returned. | 23,033 plays, 12-2 to 12-27, off the app. At the last reading before the start +7.1% and +2.9% ± 7.4 (counted again from the raw slips). By sport the NFL's are the worst, -7.3% ± 16.9: weak. | No | 12-28 "the audit's fixes" |
| Does our chance beat simple ones? | Yes. On the newer half of the days, fitted on the older: log loss 0.5928 against 0.5975 for one r a build and stat pair, 0.6037 for one r everywhere, 0.6105 for no r, 0.6148 for the build's base rate. In the NHL one r a build and pair does as well. | 198,548 two-leg slips, 12-15 to 12-27. No sportsbook close to set against. | - | 12-28 "the audit's fixes" |
| Do Max's own bets pay what they showed? | Yes so far: +14.3% shown, +16.0% ± 10.1 returned. The NFL's do not: +13.7% shown, -4.5% ± 14.9. | 2,288 settled bets with a fair when bet, to 12-27; 493 NFL. The NFL's gap is 1.9 to 2.4 errors: one to watch. | No | 12-28 "the audit's fixes" |
| Do the biggest EVs come true? | Not fully: slips at +8% and up showed +13.3% and returned +3.6%. | 14 days to 12-22. Near the edge of noise. | Nothing priced off it | 12-22 "Model check" |
| Does a bet's edge hold to the close? | Most of it: +14.4% when bet, +12.4% against the close, +14.8% flat return (range about 2% to 29%). | 1,637 bets with a fair at both, read 12-23. The return's range is wide. | - | Read off the live app 12-23 |
| Do slips with an Under do worse than all-Over ones? | Not shown: -7.5% against +9.4%, and both ranges include zero. | +EV slips, read 12-23. Weak, not a finding. | No | Read off the live app 12-23 |
| Which sport runs off? | None clearly: NBA 1.04, NFL 1.01, college basketball 1.01, NHL 0.95. College football's 0.47 was partly the grader. | 38,836 slips, 14 days. | - | 12-7 "paper account: NHL and college football off" |
| Paper account: how much of the edge does the close keep? | About 4% plus 0.36 times the edge. Return +4.5% against +11.0% expected. | 471 settled, one error about 9 points: weak. | Paper stakes only | 12-14 "paper account: stakes on the edge the close confirms" |

## Declined by Max

Do not build these again without asking him.

| Idea | His words | Date |
| --- | --- | --- |
| Mixing the price a book offers into EV or stakes | "I think a lot of these people are just wrong since it's people doing it by their own models" | 12-23 |
| The sportsbooks' prices in a fair (shown only) | "i just dont know if i want them used" | 12-9 |
| Pinnacle outside soccer | "Only FV we use pinny for is soccer" | 12-9 |
| PrizePicks beside the other books' line | "Remove prize picks. Dumb book" | 12-21 |
| Half stake on an early NBA Over slip | "Remove the half stake on early over. Don't like it after all." | 12-20 |
| A cap on a game | "Remove game cap from everything" | 12-21 |
| A cap on a typed stake | "i dont want a cap at all" | 12-21 |
| A cap on a leg | "Remove the $500 leg cap" | 12-23 |
| A floor (an r cut, a leg band) that takes out a whole build | "no floor should ever take out a full build" | 12-8 |
| The count of makers in the play rating | "I don't care about makers thing. Remove that." | 12-18 |
| A lower rating for a strong r | "take the ding off for strong r" | 12-18 |
| A price's age in the rating | "I don't want price age. That'll change constantly" | 12-18 |
| Polymarket's 70% fee rebate counted in EV | "No." | 12-10 |
| Shots in the NHL builds | "I don't think we need any shots in any of the builds" | 12-8 |
| First goal and winning margin | "no first goal, no winning margin" | 12-8 |
| A price off history for a team's TDs or yards | "No. Just don't do that marker" | 12-7 |
| College football long shots | "Remove long shots (+500) from ever fetching for CFB" | 12-4 |
| A guessed fair on a low line | "Don't guess on lines this low" | 12-16 |
| Kalshi cash-outs | "Remove all the code from that. It's never good." | 12-4 |
| Three goals legs on every soccer game | "3 leg just for this game. I don't need every game." | 12-12 |
| Second rungs in the usage swap | "To many. Stick to main lines" | 12-15 |
| The Ladder boards | "We don't use ladder board" | 12-9 |
| NHL third and fourth lines | "yes cut F3 and F4, all books" | 12-8 |

## Open: not known yet

Things `CHANGES.md` says were never measured, and that move a price.

- **Whether the 3c walk evens out Overs and Unders**, and whether it predicts better than 15c. It went in on 12-22 off the prices, not off results.
- **Whether Overs or Unders are sharper in the morning.** The study has read it since 12-23 (`/api/side-study`, the Model check page). A verdict needs five days.
- **Depth on props.** The depth study's result is on game lines only.
- **The width a book is weighed by.** The weight uses the top of the book while the price is the walk's, so a 1c top with a few contracts behind it can carry 80% of a fair (the 12-20 audit).
- **Whether the 5 to 8c prop books help.** 69 of 2,048 NFL legs moved; none was graded with and without them.
- **The sportsbooks' price against ours at the close.** The book study has kept it since 12-21 (`/api/book-study`, 30 days).
- **The sportsbooks' weight on thin college lines.** Never fitted.
- **What a voided first-half leg settles at on Novig.** Our own fair is used; no settled slip with a tied half has been seen. ProphetX pays $0.50 a contract on a tie since 12-16 (its rules page, read 12-24); how a ProphetX slip with such a leg should be priced for it was not looked at.
- **College basketball road favourites under 12 points.** Their r's may be 0.04 lower than at home. One of the 12-29 leads; look again at the season's end.
- **NHL: a forward with a defenceman, points + points.** The r may be 0.03 to 0.07 low (12-29).
- **NHL forwards on one line with a last-10 share of 50 to 62%.** Not settled on 12-29.
- **A push on a whole-number spread or total.** Not counted.
- **Prop + spread leads.** They had hit 6 of 45 on 12-22; why is not known.
- **NFL three legs.** Only quarterback + receiver + line has a measured cut, and it was not measured again after the r's fell.
- **Moving a leg off the main line** on spreads, first halves and the other sports. Only NBA totals and team totals, and the college rungs Novig does not list, use a curve.
- **Why Novig's college basketball prices do not follow the line.** Seen on one game and a few quotes.
- **Soccer favourites of 70% or more in MLS and Liga MX.**
- **Whether one bet a day keeps a Kalshi key's quotes cheap.** Not tried.
- **The play rating's steps.** A first guess, not fitted.
- **ProphetX's fee** against a slip in the app with a stake in.
