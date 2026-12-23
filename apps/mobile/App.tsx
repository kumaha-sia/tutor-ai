import React, { useState } from 'react';
import { View, Pressable, StatusBar } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { AppText } from './src/components/UI';
import { Home, Learn, Profile, Progress, Tab, Tutor, Welcome } from './src/screens/Screens';
import { AssessmentFlow, AuthFlow, CourseDetailFlow, LessonCompleteFlow, LessonFlow, OnboardingFlow, ProfileEditFlow, SettingsFlow, SubscriptionFlow, VoiceSessionFlow } from './src/screens/CompleteFlows';

function AppShell() {
 const {theme}=useTheme();
 const [screen,setScreen]=useState('welcome'); const [tab,setTab]=useState<Tab>('Home'); const [history,setHistory]=useState<string[]>([]);
 const open=(name:string)=>{setHistory(h=>[...h,screen]);setScreen(name);};
 const back=()=>{setScreen(history[history.length-1]||'Home');setHistory(h=>h.slice(0,-1));};
 const goTab=(t:Tab)=>{setTab(t);setScreen(t);setHistory([]);};
 const navProps={navigate:goTab,openScreen:open};
 const tabs:{name:Tab;icon:string;active:string}[]=[{name:'Home',icon:'home-outline',active:'home'},{name:'Learn',icon:'book-outline',active:'book'},{name:'AI Tutor',icon:'chatbubble-ellipses-outline',active:'chatbubble-ellipses'},{name:'Progress',icon:'stats-chart-outline',active:'stats-chart'},{name:'Profile',icon:'person-outline',active:'person'}];
 const isMain=['Home','Learn','AI Tutor','Progress','Profile'].includes(screen);
 const finishOnboarding=()=>{open('Create account');};
 const finishAuth=()=>{setScreen('Home');setTab('Home');setHistory([]);};
 const render=()=>{
  if(screen==='welcome') return <Welcome onStart={()=>open('Onboarding')} onLogin={()=>open('Sign in')}/>;
  if(screen==='Onboarding') return <OnboardingFlow onBack={back} onComplete={finishOnboarding}/>;
  if(screen==='Create account') return <AuthFlow mode="register" onBack={back} onComplete={()=>open('Verify email')} open={open}/>;
  if(screen==='Sign in') return <AuthFlow mode="login" onBack={back} onComplete={finishAuth} open={open}/>;
  if(screen==='Forgot password') return <AuthFlow mode="forgot" onBack={back} onComplete={back}/>;
  if(screen==='Verify email') return <AuthFlow mode="verify" onBack={back} onComplete={finishAuth}/>;
  if(screen==='Reset password') return <AuthFlow mode="reset" onBack={back} onComplete={back}/>;
  if(screen==='Home') return <Home {...navProps}/>;
  if(screen==='Learn') return <Learn {...navProps}/>;
  if(screen==='AI Tutor') return <Tutor {...navProps}/>;
  if(screen==='Progress') return <Progress {...navProps}/>;
  if(screen==='Profile') return <Profile {...navProps} onLogout={()=>{setScreen('welcome');setHistory([]);}}/>;
  if(screen==='Lesson'||screen==='Daily Conversation') return <LessonFlow onBack={back} onComplete={()=>{setScreen('Lesson complete');setHistory(h=>[...h.slice(0,-1)]);}}/>;
  if(screen==='Lesson complete') return <LessonCompleteFlow onBack={()=>goTab('Home')} onComplete={()=>goTab('Learn')}/>;
  if(screen==='Assessment'||screen==='Placement test') return <AssessmentFlow onBack={back} onComplete={()=>goTab('Progress')}/>;
  if(screen==='Subscription') return <SubscriptionFlow onBack={back}/>;
  if(['Everyday English','English for Work','Travel with Confidence','Grammar Essentials','Learning plan'].includes(screen)) return <CourseDetailFlow title={screen} onBack={back} onStart={()=>open('Lesson')}/>;
  if(screen==='Voice practice'||screen==='Free Talk'||screen==='Roleplay'||screen==='Pronunciation'||screen==='Interview Practice') return <VoiceSessionFlow onBack={back} onComplete={()=>goTab('AI Tutor')}/>;
  if(screen==='Edit profile') return <ProfileEditFlow onBack={back}/>;
  if(['Learning preferences','Notifications','Privacy and data','Help and support','Language and accessibility'].includes(screen)) return <SettingsFlow title={screen} onBack={back}/>;
  return <SettingsFlow title={screen} onBack={back}/>;
 };
 return <SafeAreaView style={{flex:1,backgroundColor:theme.colors.canvas}} edges={['top','left','right']}><StatusBar barStyle={theme.mode==='dark'?'light-content':'dark-content'} backgroundColor={theme.colors.canvas}/><View style={{flex:1}}>{render()}</View>
 {isMain?<View style={{height:66,backgroundColor:theme.colors.surface,borderTopWidth:1,borderTopColor:theme.colors.border,flexDirection:'row',justifyContent:'space-around',alignItems:'center',paddingBottom:4}}>{tabs.map(t=><Pressable key={t.name} onPress={()=>goTab(t.name)} style={{flex:1,alignItems:'center',justifyContent:'center',gap:3,minHeight:54}}><Ionicons name={(tab===t.name?t.active:t.icon) as any} size={21} color={tab===t.name?theme.colors.primary:theme.colors.textTertiary}/><AppText size={10} weight={tab===t.name?'700':'500'} color={tab===t.name?theme.colors.primary:theme.colors.textTertiary}>{t.name}</AppText></Pressable>)}</View>:null}
 <View style={{height:4,backgroundColor:theme.colors.surface,alignItems:'center',justifyContent:'center'}}><View style={{width:108,height:4,borderRadius:4,backgroundColor:theme.colors.textPrimary,opacity:.75}}/></View></SafeAreaView>;
}
export default function App(){return <SafeAreaProvider><ThemeProvider><AppShell/></ThemeProvider></SafeAreaProvider>;}
