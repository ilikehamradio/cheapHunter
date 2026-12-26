// The pair screen's parts that the guide screenshot script taps and fills (guide-screenshots.mjs), kept here so
// tests/components/guideShotSelectors.test.ts can run the same selectors against the real screen: a renamed box
// or step fails there, not halfway through a shoot.
export const PAIR = {
  /** "How do you want to connect?": the three choices */
  choices: '[data-test="connect-choices"]',
  scan: '[data-test="connect-scan"]',
  stepScan: '[data-test="step-scan"]',
  otherWays: '[data-test="other-ways"]',
  type: '[data-test="connect-type"]',
  /** Type the address: its two boxes */
  address: 'input[aria-label="Server address"]',
  key: 'input[aria-label="Access key or pairing code"]',
  /** the button's name */
  connect: 'Connect',
};
