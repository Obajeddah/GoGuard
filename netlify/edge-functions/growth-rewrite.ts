import type { Context } from "https://edge.netlify.com";

export default async (request: Request, context: Context) => {
  const url = new URL(request.url);
  if (url.hostname === "growth.goguard.ng" && url.pathname === "/") {
    return context.rewrite(new URL("/growth", url.origin));
  }
  return;
};

export const config = {
  path: "/*",
};