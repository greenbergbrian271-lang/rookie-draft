import styles from "./AnalystReports.module.css";
/** NFLSE's own icon, loaded from their site, with a rank beside it. */
export default function NflseBadge({rank,title}:{rank:string|number;title?:string}){
  // eslint-disable-next-line @next/next/no-img-element
  return <span className={styles.badge} title={title}><img src="/nflse/icon.svg" alt="NFLSE" width={14} height={14}/>#{rank}</span>;
}
