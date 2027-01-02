/** A team's emailed invitation opened in the app (`labib://cloud/invite?token=…`): signed in with that email, it is on app/start.tsx to accept. */
import { Redirect } from 'expo-router';

export default function Invite() {
  return <Redirect href={{ pathname: '/start', params: { path: 'existing' } }} />;
}
