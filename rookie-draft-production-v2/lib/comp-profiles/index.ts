import type {CompProfile} from "@/lib/comp-profiles/types";
import {compProfiles2016} from "@/lib/comp-profiles/2016";
import {compProfiles2017} from "@/lib/comp-profiles/2017";
import {compProfiles2018} from "@/lib/comp-profiles/2018";
import {compProfiles2019} from "@/lib/comp-profiles/2019";
import {compProfiles2020} from "@/lib/comp-profiles/2020";
import {compProfiles2021} from "@/lib/comp-profiles/2021";
import {compProfiles2022} from "@/lib/comp-profiles/2022";
import {compProfiles2023} from "@/lib/comp-profiles/2023";
import {compProfiles2024} from "@/lib/comp-profiles/2024";
import {compProfiles2025} from "@/lib/comp-profiles/2025";

/** Analytics-only comp profiles (no scouting profile). Add each backfilled class here. */
export const allCompProfiles:CompProfile[]=[...compProfiles2016,...compProfiles2017,...compProfiles2018,...compProfiles2019,...compProfiles2020,...compProfiles2021,...compProfiles2022,...compProfiles2023,...compProfiles2024,...compProfiles2025];
