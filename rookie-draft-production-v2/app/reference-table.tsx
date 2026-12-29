export default function ReferenceTable({ rows }: { rows: readonly (readonly any[])[] }) {
  if (!rows.length) return <div className="empty">No source rows.</div>;
  const width = Math.max(...rows.map(r => r.length));
  return (
    <div className="sheet-wrap">
      <table className="reference-table">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {Array.from({ length: width }, (_, j) =>
                i === 0 ? <th key={j}>{r[j] ?? ""}</th> : <td key={j}>{r[j] ?? ""}</td>,
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
