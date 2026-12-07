import type { ReactNode } from "react";
import { AppNavMenu } from "@/components/AppNavMenu";
import { APP_CATEGORY_LABEL, APP_NAME } from "@/lib/appBranding";

type AppBrandHeaderProps = {
  pageTitle: string;
  description?: ReactNode;
  children?: ReactNode;
};

export function AppBrandHeader({
  pageTitle,
  description,
  children,
}: AppBrandHeaderProps) {
  return (
    <header className="relative space-y-2">
      <AppNavMenu />
      <div className="pr-14">
        <p className="text-[11px] font-semibold tracking-wide text-slate-500">
          {APP_CATEGORY_LABEL}
        </p>
        <h1 className="mt-0.5 text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
          {APP_NAME}
        </h1>
        <h2 className="mt-3 border-l-4 border-sky-500 pl-2.5 text-lg font-semibold text-slate-800">
          {pageTitle}
        </h2>
        {description ? (
          <div className="mt-1.5 text-sm text-slate-600">{description}</div>
        ) : null}
        {children ? <div className="mt-2">{children}</div> : null}
      </div>
    </header>
  );
}
