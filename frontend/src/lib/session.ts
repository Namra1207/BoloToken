// Session boundary: auth is an httpOnly cookie the backend owns; the frontend's one
// duty is wiping the react-query cache so one account's data never renders for the next.

import { useQuery } from "@tanstack/react-query";
import { queryClient } from "./queryClient";
import { apiGet, apiPost } from "./api";
import type { StaffUser } from "@/lib/types";

export const ME_KEY = ["me"] as const;

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: () => apiGet<StaffUser>("/auth/me"),
    retry: false,
    staleTime: 60_000,
  });
}

export async function loginStaff(username: string, password: string): Promise<StaffUser> {
  const user = await apiPost<StaffUser>("/auth/login", { username, password });
  queryClient.removeQueries({ queryKey: ME_KEY });
  return user;
}

export async function endSession(): Promise<void> {
  try {
    await apiPost("/auth/logout");
  } finally {
    queryClient.clear(); // next login must not inherit this account's cache
  }
}
