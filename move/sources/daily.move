/// The daily challenge, drawn on chain: once per UTC day, `roll` takes a fresh number from Sui's random beacon
/// (sui::random). The game turns that number into the day's track, kart and weather, so nobody (not even the game's
/// own server) can pick or re-roll an easy challenge. Anyone may call `roll`; it only draws once per day.
module lofi_rally::daily;

use lofi_rally::rally::AdminCap;
use sui::clock::Clock;
use sui::event;
use sui::random::Random;

const DAY_MS: u64 = 86_400_000;

/// Shared: today's draw.
public struct Daily has key {
    id: UID,
    day: u64,              // days since 1970-01-01 (UTC) of the current draw
    seed: u64,             // the random number for that day
    digest: vector<u8>,    // the transaction that drew it, so anyone can look it up
    rolls: u64,            // how many days have been drawn
}

public struct DailyRolled has copy, drop { day: u64, seed: u64 }

/// One shared Daily object, made once by the deployer.
public fun create(_: &AdminCap, ctx: &mut TxContext) {
    transfer::share_object(Daily { id: object::new(ctx), day: 0, seed: 0, digest: vector[], rolls: 0 })
}

/// Draw today's challenge if it has not been drawn yet. `entry` (not public) so no other contract can call it and
/// inspect the result in the same transaction, as Sui requires for randomness.
entry fun roll(daily: &mut Daily, r: &Random, clock: &Clock, ctx: &mut TxContext) {
    let today = clock.timestamp_ms() / DAY_MS;
    if (daily.day == today) return;
    let mut g = r.new_generator(ctx);
    let seed = g.generate_u64();
    daily.day = today;
    daily.seed = seed;
    daily.digest = *ctx.digest();
    daily.rolls = daily.rolls + 1;
    event::emit(DailyRolled { day: today, seed });
}

public fun day(d: &Daily): u64 { d.day }
public fun seed(d: &Daily): u64 { d.seed }
public fun rolls(d: &Daily): u64 { d.rolls }

#[test_only]
public fun new_for_testing(ctx: &mut TxContext): Daily { Daily { id: object::new(ctx), day: 0, seed: 0, digest: vector[], rolls: 0 } }
#[test_only]
public fun destroy_for_testing(d: Daily) { let Daily { id, .. } = d; id.delete(); }
