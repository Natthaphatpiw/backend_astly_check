import { Redirect } from 'expo-router';

import { InspectionFlow } from '../inspection/Flow';
import { getSession } from '../inspection/session';

export default function Inspect() {
  const session = getSession();
  // A restored route without a running session (after the app was killed) goes back home.
  if (session == null) return <Redirect href="/" />;
  return <InspectionFlow session={session} />;
}
