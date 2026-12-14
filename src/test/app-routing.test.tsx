import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches the Team page directly", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/team").at(-1)?.routeId).toBe("/_authenticated/team");
  });
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
  it("matches the bus app sign-in inside the saved bus app scope", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/bus-app/signin").at(-1)?.routeId).toBe("/bus-app/signin");
  });
  it("matches the gate scanner sign-in inside the saved scanner app scope", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/gate-scanner/signin").at(-1)?.routeId).toBe(
      "/gate-scanner/signin",
    );
  });
  it("matches the Growth pipeline page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/pipeline").at(-1)?.routeId).toBe("/growth/pipeline");
  });
  it("matches the Growth admin acquisitions page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/acquisitions").at(-1)?.routeId).toBe("/growth/admin/acquisitions");
  });
  it("matches the Growth commissions page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/commissions").at(-1)?.routeId).toBe("/growth/commissions");
  });
  it("matches the Growth admin commissions page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/commissions").at(-1)?.routeId).toBe("/growth/admin/commissions");
  });
  it("matches the Growth tasks page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/tasks").at(-1)?.routeId).toBe("/growth/tasks");
  });
  it("matches the Growth admin tasks page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/tasks").at(-1)?.routeId).toBe("/growth/admin/tasks");
  });
  it("matches the Growth notifications page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/notifications").at(-1)?.routeId).toBe("/growth/notifications");
  });
  it("matches the Growth admin notifications page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/notifications").at(-1)?.routeId).toBe("/growth/admin/notifications");
  });
  it("matches the Growth admin territories page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/territories").at(-1)?.routeId).toBe("/growth/admin/territories");
  });
  it("matches the Growth rewards page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/rewards").at(-1)?.routeId).toBe("/growth/rewards");
  });
  it("matches the Growth admin rewards page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/rewards").at(-1)?.routeId).toBe("/growth/admin/rewards");
  });
  it("matches the Growth admin fraud page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/fraud").at(-1)?.routeId).toBe("/growth/admin/fraud");
  });
  it("matches the Growth wallet page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/wallet").at(-1)?.routeId).toBe("/growth/wallet");
  });
  it("matches the Growth admin wallet page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/wallet").at(-1)?.routeId).toBe("/growth/admin/wallet");
  });
  it("matches the Growth admin referrals page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/growth/admin/referrals").at(-1)?.routeId).toBe("/growth/admin/referrals");
  });
});
