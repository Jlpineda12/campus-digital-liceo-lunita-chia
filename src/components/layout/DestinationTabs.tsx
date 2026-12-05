"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  findActiveDestination,
  findActiveItem,
  groupItems,
  type ResolvedDestination,
} from "@/modules/core/auth/navigation";
import { NavIcon } from "./NavIcon";

/**
 * Pestañas del destino activo sobre el contenido (patrón Classroom/Canvas):
 * muestran en qué parte estás y las secciones hermanas a un toque, también en móvil.
 */
export function DestinationTabs({
  destinations,
  badges = {},
}: {
  destinations: ResolvedDestination[];
  badges?: Record<string, number>;
}) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const dest = findActiveDestination(destinations, pathname);

  // En pantallas angostas las pestañas se desplazan: deja siempre visible la activa.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const left = active.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + active.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({ left: Math.max(0, left - 24) });
    }
  }, [pathname]);

  if (!dest || dest.items.length < 2) return null;
  const activeItem = findActiveItem(dest.items, pathname);

  return (
    <nav ref={navRef} aria-label={`Secciones de ${dest.label}`} className="dest-tabs">
      <span className="dest-tabs__title">
        <NavIcon name={dest.icon} />
        {dest.label}
      </span>
      <div className="dest-tabs__list">
        {groupItems(dest.items).map((group) => (
          <div
            key={group.label ?? "todo"}
            className="dest-tabs__group"
            role={group.label ? "group" : undefined}
            aria-label={group.label}
          >
            {group.label && (
              <span className="dest-tabs__group-label" aria-hidden>
                {group.label}
              </span>
            )}
            <ul className="dest-tabs__items">
              {group.items.map((item) => {
                const count = badges[item.key] ?? 0;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      className="dest-tab"
                      aria-current={item.key === activeItem?.key ? "page" : undefined}
                    >
                      {item.short}
                      {count > 0 && (
                        <span className="dest-tab__count">
                          {count > 99 ? "99+" : count}
                          <span className="sr-only"> pendientes</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
