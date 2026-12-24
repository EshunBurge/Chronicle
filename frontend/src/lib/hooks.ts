import { useQuery } from "@tanstack/react-query";
import { get } from "./api";
import type { Collection, Profile } from "./types";

export const useProfile = () => useQuery({ queryKey: ["profile"], queryFn: () => get<Profile>("/profile") });
export const useCollections = () => useQuery({ queryKey: ["collections"], queryFn: () => get<Collection[]>("/collections") });
export const useApi = <T>(key: unknown[], path: string, enabled = true) =>
  useQuery({ queryKey: key, queryFn: () => get<T>(path), enabled });
