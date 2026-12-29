import CompsDatabase from "@/components/CompsDatabase";

export default function Page() {
  return (
    <div className="glossary-page">
      <div className="glossary-hero">
        <div>
          <div className="ey">Pro comps</div>
          <h1>Comps Database</h1>
          <p>
            Every player who can be used as a comp, with his NFL outcome to date. Open a player to see which later-class
            players remind you of him, or search a prospect to see everyone he could be comped to.
          </p>
        </div>
      </div>
      <CompsDatabase />
    </div>
  );
}
