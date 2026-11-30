/**
 * LinkPeek's real Story Search backend (server/src/story/handler.ts), for the browser tests (D80). The search
 * service and the AI are the only stand-ins (scripted.ts): fixed results from world.ts, and a scripted model that
 * answers from the prompt the real code built, quoting its sources word for word. Matching, cleaning, the evidence
 * rules, the headline check, the article's claims, the timeline and the timings are all the real thing.
 *
 * Bundled with esbuild by scripts/serve-test-pages.mjs when it starts.
 */
import { MemoryReportCache } from '../../server/src/story/cache';
import { handleStory } from '../../server/src/story/handler';
import { FixtureSearch, ScriptedModel, TODAY } from './scripted';

export { sourcePage } from './scripted';

export function realStoryBackend(): (request: Request) => Promise<Response> {
  const deps = {
    enabled: true,
    provider: new FixtureSearch(),
    model: new ScriptedModel(),
    cache: new MemoryReportCache(),
    limiter: { check: async () => 'ok' as const },
    clock: () => TODAY,
    log: () => undefined,
    spending: 'free',
  };
  return (request) => handleStory(request, deps);
}
