"use client";
import { createContext, useContext } from "react";
/** True inside a past-year (archive) scouting workspace. Shared fields show their value but can't be changed. */
export const ReadOnlyContext = createContext(false);
export const useReadOnly = () => useContext(ReadOnlyContext);
