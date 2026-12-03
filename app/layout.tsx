import type { Metadata } from 'next';
import './styles.css';

export const metadata: Metadata = {
  title: 'AI Edit Studio',
  description: 'Import video, make frame-precise cuts, and export your timeline.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
