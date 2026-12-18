// WIP not final: verification, tracked in M1 — probe of the draw source, remove in Task 28
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@wrappers/SourceProbe.gen"

get fun `test test-table#1 probe a shared module calls a draw function that only the test build imports`() {
    val dealer = testing.treasury("dealer");
    val probe = SourceProbe.fromStorage({ dummy: 0 });
    probe.deploy(dealer.address, { value: grams("1") });
    expect(probe.queuedFirst()).toEqual(7);
    expect(probe.queueEmptiedAfterPick()).toEqual(-1);
    val random = probe.randomValue();
    expect(random >= 0 && random <= 51).toBeTrue();
}
// WIP end: verification
