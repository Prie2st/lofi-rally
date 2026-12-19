#[test_only]
module lofi_rally::daily_tests;

use lofi_rally::daily;
use sui::clock;
use sui::random::{Self, Random};
use sui::test_scenario as ts;

#[test]
fun draws_once_per_day() {
    let mut sc = ts::begin(@0x0);
    random::create_for_testing(sc.ctx());
    sc.next_tx(@0xA11CE);
    let r = sc.take_shared<Random>();
    let mut clk = clock::create_for_testing(sc.ctx());
    let mut d = daily::new_for_testing(sc.ctx());

    clk.set_for_testing(3 * 86_400_000 + 5_000);
    daily::roll(&mut d, &r, &clk, sc.ctx());
    assert!(d.day() == 3 && d.rolls() == 1);
    let first = d.seed();

    clk.set_for_testing(3 * 86_400_000 + 80_000_000);   // same day: no new draw
    daily::roll(&mut d, &r, &clk, sc.ctx());
    assert!(d.rolls() == 1 && d.seed() == first);

    clk.set_for_testing(4 * 86_400_000);                // next day: a new draw
    daily::roll(&mut d, &r, &clk, sc.ctx());
    assert!(d.day() == 4 && d.rolls() == 2);

    daily::destroy_for_testing(d);
    clk.destroy_for_testing();
    ts::return_shared(r);
    sc.end();
}
