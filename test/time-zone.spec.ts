// jest.config.js runs the tests in America/St_Johns, 3 hours 30 minutes behind UTC and with daylight saving time,
// where a mistake in the handling of time zones shows; CI runs them once more with TZ=UTC. This test fails when the
// zone does not reach the processes of the tests. It is the same in class-transformer, class-validator and
// routing-controllers.
describe('time zone of the tests', () => {
  it('is the one that TZ names', () => {
    const zone = process.env.TZ;

    expect(zone).toBeTruthy();
    // Both sides go through Intl, which writes the name of a zone in one way: Etc/UTC and UTC are the same zone.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
      new Intl.DateTimeFormat(undefined, { timeZone: zone }).resolvedOptions().timeZone,
    );
  });
});
