import type { Server } from 'node:http';
export const hits: {
  postContact: number;
  posts: string[];
  robotsDisallowedVisited: number;
  loginPosts: string[];
};
export const TEST_LOGIN: { email: string; password: string };
export function startFixture(port?: number): Promise<{ server: Server; port: number; url: string }>;

export const state: { brokenLinkFixed: boolean; newBrokenImage: boolean };
