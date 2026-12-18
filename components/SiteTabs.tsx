"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Generator" },
  { href: "/gallery", label: "Gallery" },
];

export default function SiteTabs() {
  const pathname = usePathname();

  if (pathname.startsWith("/admin")) return null;

  return (
    <nav
      aria-label="Sections"
      className="mb-10 flex w-full max-w-[1100px] flex-wrap items-center justify-center gap-x-4 gap-y-3 text-sm sm:gap-8"
    >
      {TABS.map((tab) => {
        const active =
          tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`border-b-2 pb-0.5 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              active
                ? "border-red text-white"
                : "border-transparent text-grey hover:text-white"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
      <div className="relative">
        <a
          className="flex flex-col items-center relative"
          href="https://ko-fi.com/Z8Z31XR0GH"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img
            src="https://storage.ko-fi.com/cdn/kofi1.png?v=6"
            alt="Buy Me a Coffee at ko-fi.com"
            height={36}
            style={{ height: 36, border: 0 }}
          />
          <p className="text-center text-red absolute top-full left-1/2 -translate-x-1/2 whitespace-nowrap ">
            please i need money
          </p>
        </a>
        <Image
          src="/arrow.png"
          alt=""
          width={57}
          height={80}
          className="pointer-events-none absolute left-full top-1/2 ml-3 hidden -translate-y-1/2 -rotate-15 sm:block"
        />
      </div>
    </nav>
  );
}
