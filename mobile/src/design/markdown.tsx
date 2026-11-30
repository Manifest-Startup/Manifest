import * as WebBrowser from 'expo-web-browser';
import { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { parseMarkdown, type Inline } from './markdown-parse';
import { radius, space, useColors } from './tokens';
import { type } from './typography';

function InlineText({ parts }: { parts: Inline[] }) {
  const colors = useColors();
  return (
    <>
      {parts.map((part, i) => {
        switch (part.kind) {
          case 'strong':
            return (
              <Text key={i} style={{ fontWeight: '700' }}>
                {part.text}
              </Text>
            );
          case 'em':
            return (
              <Text key={i} style={{ fontStyle: 'italic' }}>
                {part.text}
              </Text>
            );
          case 'code':
            return (
              <Text key={i} style={{ fontFamily: 'Menlo', fontSize: 15, backgroundColor: colors.fill }}>
                {part.text}
              </Text>
            );
          case 'link':
            return (
              <Text
                key={i}
                style={{ color: colors.accent }}
                accessibilityRole="link"
                onPress={() => /^https?:\/\//.test(part.url) && WebBrowser.openBrowserAsync(part.url)}>
                {part.text}
              </Text>
            );
          default:
            return <Text key={i}>{part.text}</Text>;
        }
      })}
    </>
  );
}

/** Renders the Markdown documents Manifest generates, with native text styles. */
export const Markdown = memo(function Markdown({ source }: { source: string }) {
  const colors = useColors();
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  const body = [type.body, { color: colors.text }];

  return (
    <View style={{ gap: space.m }}>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'heading': {
            const style = block.level === 1 ? type.title2 : block.level === 2 ? type.title3 : type.headline;
            return (
              <Text key={i} accessibilityRole="header" style={[style, { color: colors.text, marginTop: i === 0 ? 0 : space.m }]}>
                <InlineText parts={block.inline} />
              </Text>
            );
          }
          case 'paragraph':
            return (
              <Text key={i} style={body} selectable>
                <InlineText parts={block.inline} />
              </Text>
            );
          case 'bullet':
          case 'number':
            return (
              <View key={i} style={{ flexDirection: 'row', gap: space.s, paddingLeft: block.depth * 18 }}>
                <Text style={[body, { color: colors.secondaryText, minWidth: 18 }]}>{block.kind === 'number' ? `${block.index}.` : '•'}</Text>
                <Text style={[body, { flex: 1 }]} selectable>
                  <InlineText parts={block.inline} />
                </Text>
              </View>
            );
          case 'quote':
            return (
              <View key={i} style={{ borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: space.m }}>
                <Text style={[body, { color: colors.secondaryText }]}>
                  <InlineText parts={block.inline} />
                </Text>
              </View>
            );
          case 'code':
            return (
              <ScrollView key={i} horizontal style={{ backgroundColor: colors.fill, borderRadius: radius.small, padding: space.m }}>
                <Text style={{ fontFamily: 'Menlo', fontSize: 14, color: colors.text }}>{block.text}</Text>
              </ScrollView>
            );
          case 'rule':
            return <View key={i} style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginVertical: space.s }} />;
          case 'table':
            return (
              <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ borderRadius: radius.small, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, overflow: 'hidden' }}>
                  {[block.header, ...block.rows].map((row, r) => (
                    <View key={r} style={{ flexDirection: 'row', backgroundColor: r === 0 ? colors.fill : 'transparent' }}>
                      {row.map((cell, c) => (
                        <Text key={c} style={[type.subhead, { color: colors.text, width: 150, padding: space.s, fontWeight: r === 0 ? '600' : '400' }]}>
                          <InlineText parts={cell} />
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
        }
      })}
    </View>
  );
});
