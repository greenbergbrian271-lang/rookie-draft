import type { NextConfig } from "next";

const config: NextConfig = {
  // Old addresses for pages that moved.
  // NFLSE's own logo files, served through this site so they always load.
  async rewrites() {
    return [
      {source:"/nflse/icon.svg",destination:"https://nflseshow.com/favicon.svg"},
      {source:"/nflse/wordmark.svg",destination:"https://nflseshow.com/brand/wordmark.svg"},
      // The Athletic's wordmark, from Wikimedia Commons.
      {source:"/athletic/wordmark.svg",destination:"https://upload.wikimedia.org/wikipedia/commons/a/a0/The_Athletic_wordmark_black.svg"},
    ];
  },
  async redirects() {
    return [
      {source:"/gm-tools",destination:"/",permanent:false},
      {source:"/sheet-tools",destination:"/",permanent:false},
      {source:"/post-game-review",destination:"/scouting",permanent:false},
      {source:"/draft-day-board",destination:"/draft-day",permanent:false},
      {source:"/nfl-draft.html",destination:"/nfl-draft-war-room",permanent:false}, // the War Room used to be its own page
      {source:"/in-season-management/playoff-lineups",destination:"/in-season-management/playoffs?view=lineups",permanent:false},
      {source:"/in-season-management/playoff-bracket",destination:"/in-season-management/playoffs",permanent:false},
    ];
  },
  images: {
    remotePatterns: [
      {protocol:"https",hostname:"a.espncdn.com"},
    ],
  },
};

export default config;
