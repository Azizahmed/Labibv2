/** The payment page came back (`labib://cloud/checkout-done?status=…&order=…`): noted, then app/start.tsx shows where the plan is. */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { checkoutFromParams } from '../../src/core/cloudStart';
import { cloud, closePage } from '../../src/platform/cloud';
import { Front } from '../../src/ui/Front';

export default function CheckoutDone() {
  const back = checkoutFromParams(useLocalSearchParams<{ status?: string; order?: string }>());
  const router = useRouter();
  const key = back ? `${back.order}:${back.status}` : '';
  useEffect(() => {
    closePage();
    if (back) void cloud.checkoutBack(back);
    // back to the plans that opened the page, when they are still there
    router.dismissTo('/start');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <Front>{null}</Front>;
}
