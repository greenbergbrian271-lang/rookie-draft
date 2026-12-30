"use client";
import StillWatchingList, { useStillWatching } from "@/components/StillWatchingList";
import styles from "@/app/home.module.css";

// Homepage list of Returning, still watching. Shown any time of year someone is on it, so nobody is forgotten.
export default function StillWatchingPanel({ draftClass }: { draftClass: number }) {
  const { players } = useStillWatching(draftClass);
  if (!players.length) return null;
  return (
    <section className={styles.declSection} aria-labelledby="still-watching-title">
      <div className={styles.nextQueueHead}>
        <div>
          <h2 id="still-watching-title">Returning, still watching</h2>
          <p>
            Each one moves to {draftClass + 1} on February 1, or once his team&apos;s games are out of In Progress and
            Need to Grade.
          </p>
        </div>
      </div>
      <StillWatchingList players={players} />
    </section>
  );
}
