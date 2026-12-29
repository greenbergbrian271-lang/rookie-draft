"use client";
import { useState } from "react";
import { DIVISIONS, TEAM_ABBR, TEAM_META } from "@/lib/war-room/data";
import { POSITIONS, norm, type Graded, type WarRoomModel } from "@/lib/war-room/model";
import { Grade, PlayerName, TeamLogo, fmt } from "./parts";
import styles from "./war-room.module.css";

const pos = (slot: string) => slot.replace(/\d/, "");
function Player({ slot, player, team, run }: { slot: string; player?: Graded; team: string; run?: number | null }) {
  if (!player) return null;
  return (
    <div className={styles.player}>
      <small>{slot}</small>
      <strong>
        <PlayerName name={player[0]} pos={pos(slot)} team={team} />
      </strong>
      <div>
        <Grade label="OFF" value={player[1]} />
        {run !== undefined && <Grade label="RBK" value={run} />}
      </div>
    </div>
  );
}

export function DepthView({ model, gradeLabel }: { model: WarRoomModel; gradeLabel: string }) {
  const [active, setActive] = useState("");
  const jump = (team: string) => {
    setActive(team);
    document.getElementById("depth-" + norm(team))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <>
      <nav className={styles.teamBar} aria-label="Jump to a team">
        {DIVISIONS.map(d => (
          <div key={d.conf + d.division}>
            {d.teams.map(team => (
              <button
                key={team}
                type="button"
                title={team}
                aria-label={team}
                className={active === team ? styles.teamActive : ""}
                onClick={() => jump(team)}
              >
                <TeamLogo team={team} size={24} />
                <span>{TEAM_ABBR[team]}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <p className={"muted " + styles.gradeNote}>
        {gradeLabel} · OFF offense, PBK pass block, RBK run block · 80+ good, 65+ average
      </p>
      {DIVISIONS.map(d => (
        <section key={d.conf + d.division} className={styles.division}>
          <h2>
            {d.conf} {d.division}
          </h2>
          {d.teams.map(team => {
            const x = model.depth[team],
              m = TEAM_META[team],
              run = (p?: Graded) => (p ? ((x.teRun || []).find(r => norm(r[0]) === norm(p[0]))?.[1] ?? null) : null);
            const units: [string, number | null][] = [
              ["Weapons", x.summary.weapons],
              ["RB", x.summary.rb],
              ["WR", x.summary.wr],
              ["TE", x.summary.te],
              ["Pass block", x.overallPassBlock],
              ["Run block", x.overallRunBlock],
            ];
            return (
              <article
                key={team}
                id={"depth-" + norm(team)}
                className={styles.depthCard}
                style={{ "--team": m.primary, "--team2": m.secondary } as React.CSSProperties}
              >
                <header>
                  <TeamLogo team={team} size={40} onColor />
                  <h3>{team}</h3>
                  <dl aria-label="Landing spot scores">
                    {POSITIONS.map(p => (
                      <div key={p}>
                        <dt>{p}</dt>
                        <dd>{fmt(model.env[team][p].score, 1)}</dd>
                      </div>
                    ))}
                  </dl>
                </header>
                <div className={styles.depthBody}>
                  <div className={styles.skill}>
                    <Player slot="QB" player={x.qb} team={team} />
                    <Player slot="RB1" player={x.rb1} team={team} />
                    <Player slot="RB2" player={x.rb2} team={team} />
                    <Player slot="WR1" player={x.wr1} team={team} />
                    <Player slot="WR2" player={x.wr2} team={team} />
                    <Player slot="WR3" player={x.wr3} team={team} />
                    <Player slot="TE1" player={x.te1} team={team} run={run(x.te1)} />
                    <Player slot="TE2" player={x.te2} team={team} run={run(x.te2)} />
                  </div>
                  <h4>Offensive line</h4>
                  <div className={styles.line}>
                    {x.ol.map(([slot, name, pass, rb]) => (
                      <div key={slot} className={styles.player}>
                        <small>{slot}</small>
                        <strong>{name}</strong>
                        <div>
                          <Grade label="PBK" value={pass} />
                          <Grade label="RBK" value={rb} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <h4>Unit grades</h4>
                  <div className={styles.units}>
                    {units.map(([label, v]) => (
                      <Grade key={label} label={label} value={v} />
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </>
  );
}
