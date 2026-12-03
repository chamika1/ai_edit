import type { Metadata } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import './ui-tokens.css';
import './styles.css';
import './studio-theme.css';

export const metadata: Metadata = {
  title: 'AI Edit Studio',
  description: 'Import video, make frame-precise cuts, and export your timeline.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className="dark"><body className={`${GeistSans.variable} ${GeistMono.variable}`}>{children}</body></html>;
}
