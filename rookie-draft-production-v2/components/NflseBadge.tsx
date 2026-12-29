import styles from "./AnalystReports.module.css";
/** NFLSE's own icon, loaded from their site, with a rank or its name beside it. */
export default function NflseBadge({ rank, title }: { rank?: string | number; title?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <span className={styles.badge} title={title}>
      <img src="/nflse/icon.svg" alt={rank ? "NFLSE" : ""} width={14} height={14} />
      {rank ? "#" + rank : "NFLSE"}
    </span>
  );
}
