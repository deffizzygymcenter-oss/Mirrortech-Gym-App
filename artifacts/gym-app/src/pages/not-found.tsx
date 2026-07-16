import { AlertCircle } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background">
      <div className="w-full max-w-md mx-4 border border-border bg-card p-8 space-y-4">
        <div className="flex items-center gap-3">
          <AlertCircle className="h-8 w-8 text-primary flex-shrink-0" />
          <h1 className="text-2xl font-display font-black text-foreground tracking-wide uppercase">404 — Not Found</h1>
        </div>
        <p className="font-mono text-sm text-muted-foreground">
          This page does not exist. Did you forget to add it to the router?
        </p>
      </div>
    </div>
  );
}
