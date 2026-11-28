import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Minecraft Crafting Challenge',
  description: 'Denní výzva v Minecraft craftingu.',
  icons: '/icons/minecraft_crafting_table.png',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="cs"><body>{children}</body></html>;
}
