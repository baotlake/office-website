import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { registerAppTools } from "@/utils/app-tools";

/** Registers the site-wide WebMCP tools (opening documents) in WebMCP browsers. */
export function WebMcpAppTools() {
  const router = useRouter();
  useEffect(() => {
    const controller = new AbortController();
    registerAppTools(
      (options) => router.navigate(options as Parameters<typeof router.navigate>[0]),
      controller.signal,
    );
    return () => controller.abort();
  }, [router]);
  return null;
}
