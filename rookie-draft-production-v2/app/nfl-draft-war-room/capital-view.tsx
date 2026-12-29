"use client";
import { num2 } from "@/lib/format-number";
import { useState } from "react";
import { CAPITAL } from "@/lib/war-room/data";
import { POSITIONS, capitalAt, roundFor } from "@/lib/war-room/model";
import styles from "./war-room.module.css";

const LAST = Math.max(...Object.values(CAPITAL).map(a => a.length));
const tone = (v: number) => (v >= 8 ? styles.good : v >= 4 ? styles.wait : styles.bad);

export function CapitalView() {
  const [round, setRound] = useState(0);
  const picks = Array.from({ length: LAST }, (_, i) => i + 1).filter(n => !round || roundFor(n) === round);
  return (
    <>
      <div className={styles.filters}>
        <div className="chips" role="group" aria-label="Round">
          {[0, 1, 2, 3, 4, 5, 6, 7].map(r => (
            <button
              key={r}
              type="button"
              aria-pressed={round === r}
              className={round === r ? "active" : ""}
              onClick={() => setRound(r)}
            >
              {r ? "Round " + r : "All rounds"}
            </button>
          ))}
        </div>
      </div>
      <section className={"card " + styles.flush}>
        <table className={"data-table " + styles.capital}>
          <thead>
            <tr>
              <th>Pick</th>
              {POSITIONS.map(p => (
                <th key={p} className="num">
                  {p}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {picks.map((n, i) => (
              <tr key={n} className={i && roundFor(n) !== roundFor(picks[i - 1]) ? styles.roundStart : ""}>
                <td>
                  <strong>{n}</strong> <small className="muted">Round {roundFor(n)}</small>
                </td>
                {POSITIONS.map(p => {
                  const v = capitalAt(n, p);
                  return (
                    <td key={p} className={"num " + tone(v)}>
                      {num2(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
            {(!round || round === 7) && (
              <tr className={styles.roundStart}>
                <td>
                  <strong>Undrafted</strong>
                </td>
                {POSITIONS.map(p => (
                  <td key={p} className={"num " + styles.bad}>
                    0.00
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
