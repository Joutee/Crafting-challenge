'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const destinations = [
  { href: '/', label: 'Daily Challenge', compact: 'Daily', icon: 'grass_block' },
  { href: '/create', label: 'Create Challenge', compact: 'Create', icon: 'crafting_table' },
  { href: '/join', label: 'Join by Code', compact: 'Join', icon: 'name_tag' },
];

export function SiteNav() {
  const pathname = usePathname();
  const current = pathname === '/daily' ? '/' : pathname;

  return (
    <nav className="site-nav" aria-label="Main navigation">
      <ul>
        {destinations.map(({ href, label, compact, icon }) => {
          const content = <>
            <Image src={`/icons/minecraft_${icon}.png`} alt="" width={28} height={28} unoptimized />
            <span className="nav-label">{label}</span>
            <span className="nav-compact">{compact}</span>
          </>;
          return (
            <li key={href}>
              {current === href
                ? <span className="nav-item" aria-current="page">{content}</span>
                : <Link className="nav-item" href={href}>{content}</Link>}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
