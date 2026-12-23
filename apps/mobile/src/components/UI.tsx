import React from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { Theme } from '../theme/tokens';
import { useTheme } from '../theme/ThemeContext';

export function Screen({ children, style }: React.PropsWithChildren<{style?: StyleProp<ViewStyle>}>) {
  const { theme } = useTheme();
  return <View style={[{ flex: 1, backgroundColor: theme.colors.canvas }, style]}>{children}</View>;
}
export function Page({ children }: React.PropsWithChildren) {
  return <Screen><View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28 }}>{children}</View></Screen>;
}
export function AppText({ children, size=14, weight='400', color, style }: React.PropsWithChildren<{size?: number; weight?: '400'|'500'|'600'|'700'; color?: string; style?: any}>) {
  const { theme } = useTheme();
  const resolvedColor = color === 'secondary' ? theme.colors.textSecondary
    : color === 'tertiary' ? theme.colors.textTertiary
    : color === 'primary' ? theme.colors.primary
    : color || theme.colors.textPrimary;
  return <Text style={[{ color: resolvedColor, fontSize: size, fontWeight: weight, lineHeight: size * 1.45 }, style]}>{children}</Text>;
}
export function Card({ children, style, onPress }: React.PropsWithChildren<{style?: any; onPress?: () => void}>) {
  const { theme } = useTheme();
  const content = <View style={[{ backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 18, padding: 16 }, style]}>{children}</View>;
  return onPress ? <Pressable onPress={onPress}>{content}</Pressable> : content;
}
export function Button({ title, onPress, variant='primary', disabled=false, loading=false, style }: {title:string; onPress:()=>void; variant?:'primary'|'secondary'|'ghost'; disabled?:boolean; loading?:boolean; style?:any}) {
  const { theme } = useTheme();
  const bg = variant === 'primary' ? theme.colors.primary : variant === 'secondary' ? theme.colors.primarySoft : 'transparent';
  const fg = variant === 'primary' ? '#FFFFFF' : theme.colors.primary;
  return <Pressable accessibilityRole="button" disabled={disabled || loading} onPress={onPress} style={({pressed})=>[styles.button,{backgroundColor:bg, borderColor:variant==='secondary'?theme.colors.border:'transparent', opacity:disabled?0.45:pressed?0.82:1},style]}>
    {loading ? <ActivityIndicator color={fg}/> : <Text style={{color:fg,fontWeight:'700',fontSize:15}}>{title}</Text>}
  </Pressable>;
}
export function Field({ label, ...props }: TextInputProps & {label:string}) {
  const { theme } = useTheme();
  return <View style={{gap:7, marginBottom:14}}>
    <AppText size={13} weight="600">{label}</AppText>
    <TextInput placeholderTextColor={theme.colors.textTertiary} {...props} style={[styles.field,{backgroundColor:theme.colors.surface,borderColor:theme.colors.border,color:theme.colors.textPrimary},props.style]}/>
  </View>;
}
export function ProgressBar({ value, color }: {value:number;color?:string}) {
  const { theme } = useTheme();
  return <View style={{height:8,backgroundColor:theme.colors.surfaceSubtle,borderRadius:20,overflow:'hidden'}}>
    <View style={{width:`${Math.max(0,Math.min(100,value))}%`,height:8,backgroundColor:color||theme.colors.primary,borderRadius:20}}/>
  </View>;
}
export function Header({ title, subtitle, right }: {title:string;subtitle?:string;right?:React.ReactNode}) {
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:20}}>
    <View style={{flex:1,gap:3}}><AppText size={26} weight="700">{title}</AppText>{subtitle ? <AppText color="secondary">{subtitle}</AppText> : null}</View>{right}
  </View>;
}
const styles = StyleSheet.create({
  button:{minHeight:52,borderRadius:16,alignItems:'center',justifyContent:'center',paddingHorizontal:18,borderWidth:1},
  field:{height:52,borderWidth:1,borderRadius:13,paddingHorizontal:14,fontSize:15},
});
