/**
 * This file only exists so the "+" has a slot in the tab bar. The button
 * opens the Add screen itself. If this screen is ever reached some other
 * way, it sends you on to Add.
 */
import { Redirect } from 'expo-router';

export default function NewTab() {
  return <Redirect href="/add" />;
}
