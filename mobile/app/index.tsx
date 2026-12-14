// Entry route: sends the driver to the right place for the session state.
import { Redirect } from 'expo-router';
import { useAppSelector } from '../src/core/store';

export default function Index() {
  const status = useAppSelector((s) => s.session.status);
  if (status === 'loading') return null;
  return <Redirect href={status === 'signedIn' ? '/deliveries' : '/login'} />;
}
