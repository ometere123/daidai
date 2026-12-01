import { connection } from 'next/server';
import Prototype from '../prototype';
import { readFixtureWorkspace } from '../invoice-workspace';

import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Demo (synthetic data)' };

export default async function DemoPage() {
  await connection();
  return <><Prototype workspace={readFixtureWorkspace(Date.now())} /></>;
}
