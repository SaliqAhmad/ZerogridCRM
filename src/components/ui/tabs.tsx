import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & { mobileRail?: boolean }
>(({ className, mobileRail, ...props }, ref) => {
  const list = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(ref, () => list.current!, []);
  React.useEffect(() => {
    const rail = list.current;
    if (!mobileRail || !rail) return;

    const reveal = () => {
      if (rail.scrollWidth <= rail.clientWidth) return;
      const item = rail.querySelector('[role="tab"][data-state="active"]');
      if (!item) return;
      const bounds = rail.getBoundingClientRect();
      const target = item.getBoundingClientRect();
      if (target.right > bounds.right) rail.scrollLeft += Math.ceil(target.right - bounds.right);
      else if (target.left < bounds.left) rail.scrollLeft -= Math.ceil(bounds.left - target.left);
    };
    reveal();
    const observer = new MutationObserver(reveal);
    observer.observe(rail, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    const resize = new ResizeObserver(reveal);
    resize.observe(rail);
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, [mobileRail]);
  return (
    <TabsPrimitive.List
      ref={list}
      data-mobile-rail={mobileRail ? "" : undefined}
      className={cn(
        "inline-flex h-auto max-w-full flex-wrap items-center justify-start md:h-9 md:flex-nowrap md:justify-center rounded-lg bg-muted p-1 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center whitespace-normal sm:whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
