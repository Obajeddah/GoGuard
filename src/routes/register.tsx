import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/register")({
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center px-6 text-center">
      <div>
        <h1 className="text-2xl font-bold">This link is no longer active</h1>
        <p className="mt-2 text-muted-foreground">
          Please ask your school for the current registration link.
        </p>
      </div>
    </div>
  ),
  component: () => <Outlet />,
});
