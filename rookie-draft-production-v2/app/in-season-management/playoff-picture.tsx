"use client";

import { NISKAYUNA_FINAL_BONUS, teamLabel, type PlayoffEntry, type PlayoffPairing, type PlayoffPicture as Picture, type StandingRow } from "@/lib/in-season";
import { ManagerLink } from "./league-nav";
import css from "./playoff-picture.module.css";

const TIER_TEXT = { upper: "Upper bracket (double elimination)", lower: "Lower bracket (single elimination)", out: "Handelbowl" } as const;
const signed = (value: number) => `${value > 0 ? "+" : ""}${Number.isInteger(value) ? value : value.toFixed(1)}`;

function Side({ row, align, boost, score, won, onOpenManager }: { row: StandingRow; align?: "right"; boost: number; score: number | null; won: boolean; onOpenManager?: (id: string) => void }) {
  return (
    <div className={`${css.team} ${align === "right" ? css.right : ""}`}>
      <b>#{row.rank}</b>
      {row.isMine ? <strong>{teamLabel(row.team)}</strong> : <ManagerLink ownerId={row.team.ownerId} onOpen={onOpenManager}>{teamLabel(row.team)}</ManagerLink>}
      <small>{row.wins}-{row.losses}{row.ties ? `-${row.ties}` : ""} · {row.pf.toFixed(1)} PF</small>
      {(boost > 0 || score != null) && <small className={css.scoreLine}>{score != null && <b>{score.toFixed(2)}</b>}{boost > 0 && <em className={css.boost}>+{boost} boost</em>}{won && <em className={css.won}>Won</em>}</small>}
    </div>
  );
}

function Pairings({ items, onOpenManager }: { items: PlayoffPairing[]; onOpenManager?: (id: string) => void }) {
  return (
    <>
      {items.map((item) => (
        <div className={`${css.pairing} ${item.mine ? css.mine : ""}`} key={`${item.high.team.rosterId}-${item.low.team.rosterId}`}>
          <Side row={item.high} boost={item.highBoost} score={item.highScore} won={item.winner === item.high} onOpenManager={onOpenManager} /><span className={css.vs}>vs</span><Side row={item.low} boost={item.lowBoost} score={item.lowScore} won={item.winner === item.low} align="right" onOpenManager={onOpenManager} />
        </div>
      ))}
    </>
  );
}

function Entries({ items, doneLabel, onOpenManager }: { items: PlayoffEntry[]; doneLabel: string; onOpenManager?: (id: string) => void }) {
  return (
    <ul className={css.slots}>
      {items.map((item) => (
        <li key={item.row.team.rosterId} className={`${css.entry} ${item.row.isMine ? css.mine : ""}`}>
          <span><b>#{item.row.rank}</b> {item.row.isMine ? teamLabel(item.row.team) : <ManagerLink ownerId={item.row.team.ownerId} onOpen={onOpenManager}>{teamLabel(item.row.team)}</ManagerLink>}{item.bonus > 0 && <em className={css.boost}>+{item.bonus}</em>}{item.advanced && <em className={css.won}>{doneLabel}</em>}</span>
          <strong>{item.score != null ? item.score.toFixed(2) : "—"}</strong>
        </li>
      ))}
    </ul>
  );
}

export default function PlayoffPicture({ picture, week, onOpenManager }: { picture: Picture; week?: number; onOpenManager?: (id: string) => void }) {
  const { format, mine } = picture;
  const weeks = format.weeks;
  const lastRegular = format.regularSeasonEnd;
  const gamesLeft = lastRegular && week && week <= lastRegular ? lastRegular - week + 1 : null;
  return (
    <section className={css.picture} aria-label="Playoff picture">
      <div className={css.kicker}>Playoff picture</div>
      <h4>How the playoffs work here</h4>
      <p className={css.lede}>{format.teams} teams make it. Seeds 1–{format.topTier} play a double-elimination bracket and seeds {format.topTier + 1}–{format.teams} play single elimination. {lastRegular && week && week > lastRegular ? "Seeds are locked from the final regular-season standings." : "Matchups below show where each team would land if the season ended today."}</p>
      <p className={css.lede}><b>Win boost:</b> in head-to-head games in Weeks {weeks?.round1} and {weeks?.round2}, the team with more regular-season wins adds the difference to its score. <b>Final bonus:</b> a top-{format.topTier} seed that wins both weeks gets +{NISKAYUNA_FINAL_BONUS} in the Final.</p>

      {mine && (
        <div className={css.status}>
          {lastRegular && week ? <span>{week <= lastRegular ? `Week ${week} of ${lastRegular} · ${gamesLeft} regular-season game${gamesLeft === 1 ? "" : "s"} left including this week` : "Regular season is over"}</span> : null}
          <span className={css[mine.tier]}>You are seed {mine.rank}: {TIER_TEXT[mine.tier]}</span>
          {mine.winsVsFirstOut != null && mine.rank <= format.teams && <span>{mine.winsVsFirstOut === 0 ? "Level on wins with" : `${signed(mine.winsVsFirstOut)} wins vs`} the first team out</span>}
          {mine.winsVsFirstOut != null && mine.rank > format.teams && <span>{mine.winsVsFirstOut === 0 ? "Level on wins with" : `${signed(mine.winsVsFirstOut)} wins vs`} the first team out</span>}
          {mine.winsVsTopTier != null && <span>{mine.rank <= format.topTier ? `${signed(mine.winsVsTopTier)} wins vs seed ${format.topTier + 1}` : `${signed(mine.winsVsTopTier)} wins vs seed ${format.topTier}`}</span>}
        </div>
      )}

      <div className={css.rounds}>
        <div className={css.round}>
          <h5>Round 1{weeks ? ` · Week ${weeks.round1}` : ""}</h5>
          <p>First playoff week.</p>
          <div className={css.bracket}>
            <div className={`${css.bracketTitle} ${css.upperTitle}`}>Upper bracket <span>1 v 4 · 2 v 3</span></div>
            <Pairings items={picture.upper} onOpenManager={onOpenManager} />
            <div className={`${css.rule} ${css.advance}`}>Winners are in the Final and play each other in Round 2 for the +{NISKAYUNA_FINAL_BONUS}. Losers get a second chance in Round 2.</div>
          </div>
          <div className={css.bracket}>
            <div className={`${css.bracketTitle} ${css.lowerTitle}`}>Lower bracket <span>5 v 8 · 6 v 7</span></div>
            <Pairings items={picture.lower} onOpenManager={onOpenManager} />
            <div className={`${css.rule} ${css.cut}`}>Winners move to Round 2. Losers are eliminated.</div>
          </div>
        </div>
        <div className={css.round}>
          <h5>Round 2{weeks ? ` · Week ${weeks.round2}` : ""}</h5>
          <p>The win boost applies to all three games.</p>
          <div className={css.bracket}>
            <div className={`${css.bracketTitle} ${css.upperTitle}`}>Bonus game <span>Both already in the Final</span></div>
            {picture.winnersGame ? <Pairings items={[picture.winnersGame]} onOpenManager={onOpenManager} /> : <ul className={css.slots}><li>1 v 4 winner vs 2 v 3 winner</li></ul>}
            <div className={`${css.rule} ${css.advance}`}>Winner gets +{NISKAYUNA_FINAL_BONUS} in the Final.</div>
          </div>
          <div className={css.bracket}>
            <div className={`${css.bracketTitle} ${css.lowerTitle}`}>Last chance <span>Win or go home</span></div>
            {picture.lastChance ? <Pairings items={picture.lastChance} onOpenManager={onOpenManager} /> : <ul className={css.slots}><li>1 v 4 loser vs 5 v 8 winner</li><li>2 v 3 loser vs 6 v 7 winner</li></ul>}
            <div className={`${css.rule} ${css.cut}`}>Winners reach the Final. Losers are eliminated.</div>
          </div>
        </div>
        <div className={css.round}>
          <h5>Final{weeks ? ` · Week ${weeks.final}` : ""}</h5>
          <p>Four-team free-for-all.</p>
          {picture.finalists ? <Entries items={picture.finalists} doneLabel="Champion" onOpenManager={onOpenManager} /> : <ul className={css.slots}><li>Bonus game winner <em className={css.boost}>+{NISKAYUNA_FINAL_BONUS}</em></li><li>Bonus game loser</li><li>The 2 last-chance winners</li></ul>}
          <div className={`${css.rule} ${css.advance}`}>Highest score wins the title.</div>
          {picture.handelbowl.length === 2 && weeks && (
            <div className={`${css.bracket} ${css.handel}`}>
              <div className={css.bracketTitle}>Handelbowl <span>Weeks {weeks.round1}–{weeks.final}</span></div>
              <ul className={css.slots}>
                {picture.handelbowl.map((item) => (
                  <li key={item.row.team.rosterId} className={`${css.entry} ${item.row.isMine ? css.mine : ""}`}>
                    <span><b>#{item.row.rank}</b> {item.row.isMine ? teamLabel(item.row.team) : <ManagerLink ownerId={item.row.team.ownerId} onOpen={onOpenManager}>{teamLabel(item.row.team)}</ManagerLink>}</span>
                    <strong>{item.weekly.some((value) => value != null) ? item.total.toFixed(2) : "—"}</strong>
                  </li>
                ))}
              </ul>
              <div className={css.rule}>Most total points over the three weeks wins.</div>
            </div>
          )}
        </div>
      </div>
      <p className={css.note}>{lastRegular && week && week > lastRegular ? "Seeds are from the commissioner’s bracket." : "Seeds follow the standings below."} Sleeper doesn&rsquo;t track this bracket, so it is based on the league rules: playoffs run Weeks 15–17.</p>
    </section>
  );
}
