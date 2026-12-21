import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { alertOnError, messageFor } from '@/core/api/errors';
import { config } from '@/core/config';
import { useSession } from '@/core/auth/session';
import { Avatar, Button, CircleButton, Divider, ErrorBanner, Group, Row } from '@/design/components';
import { displayName, relativeTime } from '@/design/format';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import {
  useAIKeyStatus,
  useOpenMediaLink,
  useRemoveAIKey,
  useRequestDeletion,
  useRevokeOtherSessions,
  useRevokeSession,
  useSaveAIKey,
  useSessions,
  useSocialStats,
  useSubmitFeedback,
  useUpdateAccount,
} from './queries';

function Field({ value, onChangeText, placeholder, secure, multiline, label }: { value: string; onChangeText: (v: string) => void; placeholder: string; secure?: boolean; multiline?: boolean; label: string }) {
  const colors = useColors();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.tertiaryText}
      secureTextEntry={secure}
      autoCapitalize={secure ? 'none' : 'sentences'}
      autoCorrect={!secure}
      multiline={multiline}
      accessibilityLabel={label}
      style={[type.body, { color: colors.text, backgroundColor: colors.fill, borderRadius: radius.small, paddingHorizontal: space.l, paddingVertical: 12, minHeight: multiline ? 90 : undefined, textAlignVertical: multiline ? 'top' : 'center' }]}
    />
  );
}

function ProfileSection() {
  const { user } = useSession();
  const update = useUpdateAccount();
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState(user?.firstName ?? '');
  const [last, setLast] = useState(user?.lastName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  if (!editing) {
    return (
      <Group>
        <Row title="Edit profile" subtitle={user?.bio ?? 'Name and a short bio founders see'} symbol="person.fill" symbolColor="#0A84FF" onPress={() => setEditing(true)} />
      </Group>
    );
  }
  return (
    <Group header="Profile">
      <View style={{ padding: space.l, gap: space.m }}>
        {update.error ? <ErrorBanner message={messageFor(update.error)} /> : null}
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <View style={{ flex: 1 }}>
            <Field label="First name" value={first} onChangeText={setFirst} placeholder="First name" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Last name" value={last} onChangeText={setLast} placeholder="Last name" />
          </View>
        </View>
        <Field label="Bio" value={bio} onChangeText={setBio} placeholder="What you're building, in a sentence" multiline />
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={() => setEditing(false)} />
          <Button
            title="Save"
            style={{ flex: 1 }}
            loading={update.isPending}
            onPress={() =>
              update.mutate(
                { firstName: first.trim(), lastName: last.trim(), bio: bio.trim() },
                {
                  onSuccess: () => {
                    haptics.success();
                    setEditing(false);
                  },
                },
              )
            }
          />
        </View>
      </View>
    </Group>
  );
}

function AIKeySection() {
  const status = useAIKeyStatus();
  const save = useSaveAIKey();
  const remove = useRemoveAIKey();
  const [key, setKey] = useState('');
  const configured = status.data?.configured;
  return (
    <Group header="AI" footer="Manifest's AI runs on your own OpenAI key, so you only pay for what you use. It's stored encrypted and never shown again.">
      {configured ? (
        <>
          <Row title="OpenAI key" symbol="key.fill" symbolColor="#30B0C7" value={status.data?.last4 ? `•••• ${status.data.last4}` : 'Connected'} />
          <Divider inset={58} />
          <Row
            title="Remove key"
            destructive
            chevron={false}
            onPress={() =>
              Alert.alert('Remove your OpenAI key?', 'Document generation stops until you add one again.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(undefined, { onError: alertOnError('Could not remove the key') }) },
              ])
            }
          />
        </>
      ) : (
        <View style={{ padding: space.l, gap: space.m }}>
          <T variant="headline">Add your OpenAI key</T>
          {save.error ? <ErrorBanner message={messageFor(save.error)} /> : null}
          <Field label="OpenAI API key" value={key} onChangeText={setKey} placeholder="sk-…" secure />
          <Button
            title="Save key"
            disabled={key.trim().length < 20}
            loading={save.isPending}
            onPress={() =>
              save.mutate(key.trim(), {
                onSuccess: () => {
                  haptics.success();
                  setKey('');
                },
              })
            }
          />
          <Button title="Get a key from OpenAI" kind="plain" onPress={() => void WebBrowser.openBrowserAsync('https://platform.openai.com/api-keys')} />
        </View>
      )}
    </Group>
  );
}

function ConnectionsSection() {
  const link = useOpenMediaLink();
  const data = link.data;
  if (!data?.enabled) return null;
  return (
    <Group header="Connections" footer="Founder messages travel through Open Media.">
      <Row
        title="Open Media"
        subtitle={data.linked ? (data.needsReconnect ? 'Needs reconnecting' : `@${data.handle ?? data.displayName ?? 'connected'}`) : 'Not connected'}
        symbol="link"
        symbolColor="#1D1D1F"
        value={data.linked && !data.needsReconnect ? 'Connected' : 'Connect'}
        onPress={async () => {
          await WebBrowser.openBrowserAsync(data.connectUrl ?? `${config.baseURL}/account`);
          void link.refetch();
        }}
      />
    </Group>
  );
}

/** Memory and spend: what the person's agents keep, and what Manifest's AI may cost. */
function WorkspaceSection() {
  const router = useRouter();
  return (
    <Group header="Your workspace" footer="Memory is shared by Manifest and the agents you use, like Claude or ChatGPT. They don't need your OpenAI key.">
      <Row title="Memory" subtitle="Facts and decisions your agents remember" symbol="brain" symbolColor="#AF52DE" onPress={() => router.push('/memory')} />
      <Divider inset={58} />
      <Row title="Spend and limits" subtitle="This month's AI spend and your cap" symbol="gauge.with.dots.needle.33percent" symbolColor="#FF9500" onPress={() => router.push('/spend')} />
    </Group>
  );
}

function DevicesSection() {
  const sessions = useSessions();
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();
  const list = sessions.data ?? [];
  return (
    <Group header="Signed-in devices">
      {list.map((s, i) => (
        <View key={s.sessionId}>
          {i > 0 ? <Divider inset={58} /> : null}
          <Row
            title={s.userAgent?.replace(/^Manifest for /, '') ?? s.kind ?? 'Session'}
            subtitle={s.current ? 'This device' : `Last active ${relativeTime(s.lastSeenAt ?? s.createdAt) || 'recently'}`}
            symbol={s.userAgent?.includes('iPhone') ? 'iphone' : s.kind === 'agent' ? 'cpu' : 'desktopcomputer'}
            symbolColor="#8E8E93"
            chevron={false}
            onPress={
              s.current
                ? undefined
                : () =>
                    Alert.alert('Sign out this device?', undefined, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Sign out', style: 'destructive', onPress: () => revoke.mutate(s.sessionId, { onError: alertOnError('Could not sign out that device') }) },
                    ])
            }
          />
        </View>
      ))}
      {list.length > 1 ? (
        <>
          <Divider />
          <Row title="Sign out all other devices" destructive chevron={false} onPress={() => revokeOthers.mutate(undefined, { onSuccess: haptics.success, onError: alertOnError('Could not sign out other devices') })} />
        </>
      ) : null}
    </Group>
  );
}

function FeedbackSection() {
  const { user } = useSession();
  const submit = useSubmitFeedback();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  if (!open || !user) {
    return (
      <Group header="Support">
        <Row title="Send feedback" symbol="bubble.left.fill" symbolColor="#34C759" onPress={() => setOpen(true)} />
        <Divider inset={58} />
        <Row title="Terms of Service" symbol="doc.text.fill" symbolColor="#8E8E93" onPress={() => void WebBrowser.openBrowserAsync(`${config.baseURL}/legal/terms`)} />
        <Divider inset={58} />
        <Row title="Privacy Policy" symbol="hand.raised.fill" symbolColor="#5E5CE6" onPress={() => void WebBrowser.openBrowserAsync(`${config.baseURL}/legal/privacy`)} />
      </Group>
    );
  }
  return (
    <Group header="Send feedback">
      <View style={{ padding: space.l, gap: space.m }}>
        {submit.error ? <ErrorBanner message={messageFor(submit.error)} /> : null}
        <Field label="Feedback" value={message} onChangeText={setMessage} placeholder="What should be better?" multiline />
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={() => setOpen(false)} />
          <Button
            title="Send"
            style={{ flex: 1 }}
            disabled={!message.trim()}
            loading={submit.isPending}
            onPress={() =>
              submit.mutate(
                { firstName: user.firstName || 'Manifest', lastName: user.lastName || 'user', email: user.email, message: `[Mobile ${config.appVersion}] ${message.trim()}` },
                {
                  onSuccess: () => {
                    haptics.success();
                    setMessage('');
                    setOpen(false);
                    Alert.alert('Thank you', 'Your feedback reached the team.');
                  },
                },
              )
            }
          />
        </View>
      </View>
    </Group>
  );
}

export function AccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { user, isGuest, signOut } = useSession();
  const stats = useSocialStats(isGuest ? undefined : user?.userId);
  const deletion = useRequestDeletion();
  const name = displayName(user);

  const confirmSignOut = () =>
    Alert.alert(isGuest ? 'Leave the guest workspace?' : 'Sign out?', isGuest ? 'Guest ideas are deleted after a while unless you sign in.' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          router.dismissAll();
          await signOut();
        },
      },
    ]);

  const confirmDeletion = () => {
    if (!user) return;
    Alert.prompt(
      'Delete your account?',
      `Your ideas, documents and messages are deleted. Type ${user.email} to confirm.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: (typed?: string) => {
            if ((typed ?? '').trim().toLowerCase() !== user.email.toLowerCase()) {
              Alert.alert('Email does not match', 'Nothing was deleted.');
              return;
            }
            deletion.mutate(user.email, {
              onSuccess: async () => {
                Alert.alert('Account deleted', 'Your account and its data were deleted. You have been signed out.');
                router.dismissAll();
                await signOut();
              },
              onError: (e) => Alert.alert('Could not delete', messageFor(e)),
            });
          },
        },
      ],
      'plain-text',
      '',
      'email-address',
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAwareScrollView bottomOffset={32} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.gutter, paddingBottom: insets.bottom + 40, gap: space.xl }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T variant="title2">Account</T>
          <CircleButton symbol="xmark" label="Close" size={36} onPress={() => router.back()} />
        </View>

        <View style={{ alignItems: 'center', gap: space.s }}>
          <Avatar uri={user?.profilePictureUrl} name={name || 'Guest'} size={88} />
          <T variant="title2" align="center">
            {isGuest ? 'Guest' : name}
          </T>
          {!isGuest ? (
            <T variant="subhead" tone="secondary">
              {user?.email}
            </T>
          ) : null}
          {stats.data ? (
            <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.s }}>
              {[
                { label: 'Followers', value: stats.data.followerCount },
                { label: 'Following', value: stats.data.followingCount },
              ].map((s) => (
                <View key={s.label} style={{ alignItems: 'center' }}>
                  <T variant="headline">{s.value}</T>
                  <T variant="caption" tone="secondary">
                    {s.label}
                  </T>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {isGuest ? (
          <>
            <Group footer="Sign in to message founders and keep your ideas on every device. Ideas made as a guest are not moved into your account.">
              <Row title="Sign in or create an account" symbol="person.crop.circle.badge.plus" symbolColor="#0A84FF" onPress={confirmSignOut} />
            </Group>
            <AIKeySection />
          </>
        ) : (
          <>
            <ProfileSection />
            <AIKeySection />
            <WorkspaceSection />
            <ConnectionsSection />
            <DevicesSection />
          </>
        )}
        <FeedbackSection />

        <Group>
          <Row title={isGuest ? 'Leave guest workspace' : 'Sign out'} destructive chevron={false} onPress={confirmSignOut} />
          {!isGuest ? (
            <>
              <Divider />
              <Row title="Delete account" subtitle="Permanently remove your account and data" destructive chevron={false} onPress={confirmDeletion} />
            </>
          ) : null}
        </Group>

        <T variant="caption" tone="tertiary" align="center">
          Manifest {config.appVersion}
        </T>
      </KeyboardAwareScrollView>
    </View>
  );
}
