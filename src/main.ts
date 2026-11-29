/**
 * Boot + integration (lead-owned, SPEC §0.2 Phase 2). Wires every lane through Ctx.
 * Boot order (ARCHITECTURE.md §Boot):
 *  1. platform init (SDK or mock) -> loadingStart
 *  2. locale, load save (or fresh state)
 *  3. create all systems (factories subscribe to the bus only), then init() the ones that have it
 *  4. offline earnings / rival catch-up -> 'offline:earnings'
 *  5. start the fixed loop; after the first rendered frame: loadingStop + gameplay.begin()
 */
import { BALANCE } from './config/balance';
import type { Ctx } from './core/context';
import { EventBus } from './core/events';
import { FixedLoop } from './core/loop';
import { Rng } from './core/rng';
import { createInitialState } from './core/state';
import { GameClock } from './core/time';
import { createSave } from './core/save';
import { createPlatform } from './platform/platform';
import { createAds } from './platform/ads';
import { createGameplay } from './platform/gameplay';
import { createWorld } from './world/world';
import { createRender } from './render/renderer';
import { createPlayer } from './player/controller';
import { createHazard } from './player/hazard';
import { createInput } from './input/input';
import { createMechanics } from './mechanics/mechanics';
import { createEconomy } from './economy/economy';
import { createPets } from './pets/pets';
import { createRivals } from './rivals/rivals';
import { createEvents } from './events/events';
import { createInspector } from './characters/inspector';
import { createCharacters } from './characters/characters';
import { createMuseum } from './museum/museum';
import { createUi } from './ui/ui';
import { createAudio } from './audio/audio';
import { setLocale } from './ui/i18n';

async function boot(): Promise<void> {
  const platform = await createPlatform();
  platform.loadingStart();
  setLocale(platform.locale());

  const clock = new GameClock();
  const bus = new EventBus();
  const params = new URLSearchParams(location.search);
  const ctx = {
    state: createInitialState(clock.now()),
    bus,
    clock,
    balance: BALANCE,
    rng: new Rng((clock.now() & 0x7fffffff) ^ 0x51ed),
    flags: { debug: platform.environment !== 'crazygames', capture: params.get('capture') === '1', paused: false },
    platform,
  } as unknown as Ctx;

  ctx.save = createSave(ctx);
  const loaded = ctx.save.load();
  if (loaded) ctx.state = loaded;

  ctx.gameplay = createGameplay(ctx);
  ctx.ads = createAds(ctx);
  ctx.world = createWorld(ctx);
  ctx.render = createRender(ctx);
  ctx.input = createInput(ctx);
  ctx.economy = createEconomy(ctx);
  ctx.pets = createPets(ctx);
  ctx.mechanics = createMechanics(ctx);
  ctx.hazard = createHazard(ctx);
  ctx.player = createPlayer(ctx);
  ctx.rivals = createRivals(ctx);
  ctx.events = createEvents(ctx);
  ctx.inspector = createInspector(ctx);
  ctx.characters = createCharacters(ctx);
  ctx.museum = createMuseum(ctx);
  ctx.audio = createAudio(ctx);
  ctx.ui = createUi(ctx);

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  ctx.render.init(canvas);
  ctx.input.init(canvas);
  ctx.characters.init();
  ctx.museum.init();
  ctx.audio.init();
  ctx.ui.init(uiRoot);
  if (ctx.flags.capture) {
    ctx.render.setCaptureMode(true);
    ctx.ui.setCaptureMode(true);
  }

  const loop = new FixedLoop({
    step(dt) {
      if (ctx.flags.paused) return;
      clock.advance(dt);
      ctx.state.playTimeS += dt;
      if (ctx.state.sessionCount <= 1) ctx.state.firstSessionPlayS += dt;
      ctx.input.update();
      ctx.events.update(dt);
      ctx.player.update(dt);
      ctx.mechanics.update(dt);
      ctx.pets.update(dt);
      ctx.hazard.update(dt);
      ctx.rivals.update(dt);
      ctx.inspector.update(dt);
      ctx.museum.update(dt);
      ctx.save.update(dt);
    },
    render(alpha, frameMs) {
      ctx.flags.paused = !ctx.gameplay.active;
      const dt = frameMs / 1000;
      ctx.player.interpolate(alpha);
      ctx.characters.update(dt, alpha);
      ctx.render.render(alpha, frameMs);
      ctx.ui.update(dt);
      ctx.audio.update(dt);
    },
  });
  loop.start();

  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      platform.loadingStop();
      ctx.gameplay.begin();
    }),
  );

  addEventListener('pagehide', () => ctx.save.save('pagehide', true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) ctx.save.save('hidden', true);
  });

  if (ctx.flags.debug) (window as unknown as { __dh: unknown }).__dh = { ctx, loop };
}

boot().catch((err) => {
  console.error('[boot] failed', err);
});
