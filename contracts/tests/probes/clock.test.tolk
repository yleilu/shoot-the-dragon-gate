// WIP not final: verification, tracked in M1 — probe: a message handler sees testing.setNow, remove in Task 28
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@wrappers/ClockProbe.gen"

get fun `test round#6 probe a message handler sees the time of testing.setNow`() {
    val dealer = testing.treasury("dealer");
    val probe = ClockProbe.fromStorage({ seen: 0 });
    probe.deploy(dealer.address, { value: grams("1") });
    val t0 = testing.getNow();
    testing.setNow(t0 + 500);
    probe.sendStamp(dealer.address, { value: grams("0.1") });
    expect(probe.seen()).toEqual(t0 + 500);
}
// WIP end: verification
