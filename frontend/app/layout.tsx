import type { Metadata } from 'next';
import { SiteNav } from '../components/site-nav';
import { Toaster } from '../components/toast';
import './globals.css';

export const metadata: Metadata = {
  title: 'Minecraft Crafting Challenge',
  description: 'Daily and custom Minecraft crafting challenges.',
  icons: '/icons/minecraft_crafting_table.png',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Toaster>
          <div className="site-frame">
            <SiteNav />
            {children}
          </div>
        </Toaster>
      </body>
    </html>
  );
}
