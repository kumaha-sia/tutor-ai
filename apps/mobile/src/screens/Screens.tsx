import React, { useState } from 'react';
import { ScrollView, View, Pressable, TextInput, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText, Button, Card, Field, Header, ProgressBar, Screen } from '../components/UI';
import { useTheme } from '../theme/ThemeContext';
import { ThemeMode } from '../theme/tokens';

export type Tab = 'Home'|'Learn'|'AI Tutor'|'Progress'|'Profile';
export type Navigate = (tab: Tab) => void;
type Props = { navigate: Navigate; openScreen: (screen: string) => void };

function Section({title, action, onAction}: {title:string;action?:string;onAction?:()=>void}) {
  const {theme}=useTheme();
  return <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:12,marginTop:24}}>
    <AppText size={17} weight="700">{title}</AppText>{action?<Pressable onPress={onAction}><AppText color={theme.colors.primary} weight="600" size={13}>{action}</AppText></Pressable>:null}
  </View>;
}
function Stat({label,value,icon}: {label:string;value:string;icon:string}) {
  const {theme}=useTheme();
  return <Card style={{flex:1,gap:8}}><Ionicons name={icon as any} size={20} color={theme.colors.primary}/><AppText size={21} weight="700">{value}</AppText><AppText size={12} color="secondary">{label}</AppText></Card>;
}
export function Welcome({onStart,onLogin}: {onStart:()=>void;onLogin:()=>void}) {
  const {theme}=useTheme();
  return <Screen><View style={{flex:1,padding:28,justifyContent:'space-between'}}>
    <View style={{alignItems:'center',marginTop:34}}>
      <View style={{width:86,height:86,borderRadius:28,backgroundColor:theme.colors.primary,alignItems:'center',justifyContent:'center'}}><Ionicons name="pulse" color="#fff" size={48}/></View>
      <AppText size={34} weight="700" style={{marginTop:12,letterSpacing:-1}}>LERIVO</AppText>
      <AppText color="secondary">Your voice. Your growth.</AppText>
    </View>
    <View style={{gap:16}}>
      <View style={{alignItems:'center',gap:12,marginBottom:20}}>
        <AppText size={32} weight="700" style={{textAlign:'center',lineHeight:39}}>Speak English{ '\n' }with confidence.</AppText>
        <AppText color="secondary" style={{textAlign:'center',maxWidth:300}}>Build real-world English skills with your personal AI learning companion.</AppText>
        <View style={{width:180,height:180,borderRadius:90,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center',marginTop:12}}>
          <Ionicons name="headset" size={90} color={theme.colors.primary}/>
        </View>
      </View>
      <Button title="Get started  →" onPress={onStart}/>
      <Button title="I already have an account · Sign in" variant="ghost" onPress={onLogin}/>
    </View>
  </View></Screen>;
}

export function Auth({mode,onBack,onDone}: {mode:'login'|'register';onBack:()=>void;onDone:()=>void}) {
  const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [name,setName]=useState('');
  return <Screen><ScrollView contentContainerStyle={{padding:24,paddingTop:40}}>
    <Pressable onPress={onBack} style={{marginBottom:30}}><AppText color="secondary">← Back</AppText></Pressable>
    <AppText size={30} weight="700">{mode==='login'?'Welcome back':'Create your account'}</AppText>
    <AppText color="secondary" style={{marginTop:8,marginBottom:28}}>{mode==='login'?'Continue your learning journey.':'Start building your English confidence.'}</AppText>
    {mode==='register'?<Field label="Full name" placeholder="Your name" value={name} onChangeText={setName}/> : null}
    <Field label="Email address" placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail}/>
    <Field label="Password" placeholder="Enter your password" secureTextEntry value={password} onChangeText={setPassword}/>
    {mode==='login'?<AppText color="secondary" size={12} style={{textAlign:'right',marginBottom:20}}>Forgot password?</AppText>:<AppText color="secondary" size={12} style={{marginBottom:20}}>By continuing, you agree to our Terms and Privacy Policy.</AppText>}
    <Button title={mode==='login'?'Sign in':'Create account'} onPress={onDone}/>
    <AppText color="secondary" size={12} style={{textAlign:'center',marginTop:18}}>Demo mode · authentication is not connected to a backend.</AppText>
  </ScrollView></Screen>;
}

export function Home({navigate,openScreen}:Props) {
  const {theme}=useTheme();
  return <ScrollView contentContainerStyle={{padding:20,paddingBottom:32}}>
    <Header title="Good morning, Alex 👋" subtitle="Ready for your next step?" right={<View style={{width:42,height:42,borderRadius:21,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center'}}><Ionicons name="notifications-outline" size={21} color={theme.colors.primary}/></View>}/>
    <Card style={{backgroundColor:theme.colors.deep,borderColor:theme.colors.deep,gap:12}}>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
        <View style={{gap:5}}><AppText color="#D8D2FF" size={12}>YOUR LEARNING LEVEL</AppText><AppText color="#FFFFFF" size={25} weight="700">B1 · Intermediate</AppText><AppText color="#D8D2FF" size={12}>720 / 1,000 XP</AppText></View>
        <View style={{width:58,height:58,borderRadius:18,backgroundColor:'#7562E8',alignItems:'center',justifyContent:'center'}}><AppText color="#FFFFFF" size={24} weight="700">B1</AppText></View>
      </View><ProgressBar value={72} color="#A99BFF"/>
    </Card>
    <Section title="Today's goal" action="View plan" onAction={()=>openScreen('Learning plan')}/>
    <Card style={{gap:12}}><View style={{flexDirection:'row',justifyContent:'space-between'}}><AppText weight="600">3 of 5 activities</AppText><AppText color={theme.colors.primary} weight="700">60%</AppText></View><ProgressBar value={60}/><AppText color="secondary" size={12}>You're building a great habit. Keep it going.</AppText></Card>
    <Section title="Continue learning" action="See all" onAction={()=>navigate('Learn')}/>
    <Card onPress={()=>openScreen('Lesson')} style={{flexDirection:'row',gap:14,alignItems:'center'}}>
      <View style={{width:76,height:76,borderRadius:15,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center'}}><Ionicons name="cafe-outline" size={34} color={theme.colors.primary}/></View>
      <View style={{flex:1,gap:5}}><AppText weight="700">Daily Conversation</AppText><AppText color="secondary" size={12}>At the Café · Lesson 3 · 8 min</AppText><AppText color={theme.colors.primary} size={12} weight="600">Continue lesson →</AppText></View>
    </Card>
    <Section title="Practice by skill"/>
    <View style={{flexDirection:'row',gap:10}}>
      {['Speaking','Listening'].map((x,i)=><Card key={x} onPress={()=>navigate(i===0?'AI Tutor':'Learn')} style={{flex:1,flexDirection:'row',alignItems:'center',gap:8}}><Ionicons name={i===0?'mic-outline':'headset-outline'} size={20} color={theme.colors.primary}/><AppText weight="600" size={13}>{x}</AppText></Card>)}
    </View>
    <View style={{flexDirection:'row',gap:10,marginTop:10}}>
      {['Reading','Writing'].map((x,i)=><Card key={x} onPress={()=>navigate('Learn')} style={{flex:1,flexDirection:'row',alignItems:'center',gap:8}}><Ionicons name={i===0?'book-outline':'create-outline'} size={20} color={theme.colors.primary}/><AppText weight="600" size={13}>{x}</AppText></Card>)}
    </View>
    <Section title="Your progress"/>
    <View style={{flexDirection:'row',gap:10}}><Stat label="Day streak" value="14 days" icon="flame-outline"/><Stat label="Total XP" value="3,420" icon="star-outline"/></View>
  </ScrollView>;
}

export function Learn({openScreen}:Props) {
  const {theme}=useTheme();
  const items=[['Everyday English','Build confidence in daily conversations','8 lessons','chatbubble-ellipses-outline'],['English for Work','Meetings, emails and presentations','12 lessons','briefcase-outline'],['Travel with Confidence','Useful language for your next trip','6 lessons','airplane-outline'],['Grammar Essentials','Understand patterns and use them naturally','10 lessons','school-outline']];
  return <ScrollView contentContainerStyle={{padding:20,paddingBottom:30}}>
    <Header title="Learn" subtitle="A learning path made around you."/>
    <Card style={{backgroundColor:theme.colors.primarySoft,borderColor:theme.colors.primarySoft,gap:8}}><AppText weight="700" size={18}>Your learning path</AppText><AppText color="secondary">B1 · Intermediate · 42% completed</AppText><ProgressBar value={42}/></Card>
    <Section title="Recommended courses"/>
    {items.map((item,i)=><Card key={item[0]} onPress={()=>openScreen(item[0])} style={{marginBottom:12,flexDirection:'row',gap:14,alignItems:'center'}}>
      <View style={{width:52,height:52,borderRadius:15,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center'}}><Ionicons name={item[3] as any} size={25} color={theme.colors.primary}/></View>
      <View style={{flex:1,gap:4}}><AppText weight="700">{item[0]}</AppText><AppText color="secondary" size={12}>{item[1]}</AppText><AppText color={theme.colors.primary} size={11} weight="600">{item[2]} · {i===0?'In progress':'Explore'}</AppText></View><Ionicons name="chevron-forward" size={18} color={theme.colors.textTertiary}/>
    </Card>)}
    <Section title="Quick practice"/>
    <Button title="Take a 5-minute skill check" onPress={()=>openScreen('Assessment')}/>
  </ScrollView>;
}

export function Tutor({openScreen}:Props) {
  const {theme}=useTheme();
  const modes=[['Free Talk','Practice natural conversations','chatbubbles-outline'],['Roleplay','Try real-world situations','people-outline'],['Pronunciation','Speak clearly and confidently','mic-outline'],['Interview Practice','Prepare for your next opportunity','briefcase-outline']];
  return <ScrollView contentContainerStyle={{padding:20,paddingBottom:30}}>
    <Header title="AI Tutor" subtitle="A patient partner for real conversations."/>
    <Card style={{alignItems:'center',paddingVertical:26,gap:8,backgroundColor:theme.colors.primarySoft,borderColor:theme.colors.primarySoft}}>
      <View style={{width:116,height:116,borderRadius:58,backgroundColor:theme.colors.surface,alignItems:'center',justifyContent:'center'}}><Ionicons name="headset" size={58} color={theme.colors.primary}/></View>
      <AppText size={20} weight="700">Meet your AI tutor</AppText><AppText color="secondary" style={{textAlign:'center'}}>Friendly, adaptive and ready to help you practice.</AppText>
      <Button title="Start voice practice" onPress={()=>openScreen('Voice practice')} style={{alignSelf:'stretch',marginTop:8}}/>
    </Card>
    <Section title="Choose a practice mode"/>
    {modes.map(m=><Card key={m[0]} onPress={()=>openScreen(m[0])} style={{marginBottom:10,flexDirection:'row',alignItems:'center',gap:13}}>
      <Ionicons name={m[2] as any} size={23} color={theme.colors.primary}/><View style={{flex:1,gap:3}}><AppText weight="700">{m[0]}</AppText><AppText color="secondary" size={12}>{m[1]}</AppText></View><Ionicons name="chevron-forward" color={theme.colors.textTertiary} size={18}/>
    </Card>)}
  </ScrollView>;
}

export function Voice({onBack}: {onBack:()=>void}) {
  const [recording,setRecording]=useState(false); const [elapsed,setElapsed]=useState(0);
  const {theme}=useTheme();
  return <Screen><View style={{flex:1,padding:24,justifyContent:'space-between'}}>
    <View style={{flexDirection:'row',justifyContent:'space-between'}}><Pressable onPress={onBack}><AppText>← Back</AppText></Pressable><AppText color="secondary" size={12}>AI TUTOR · ONLINE</AppText></View>
    <View style={{alignItems:'center',gap:18}}>
      <View style={{width:156,height:156,borderRadius:78,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center',borderWidth:recording?4:0,borderColor:theme.colors.primary}}><Ionicons name="headset" size={72} color={theme.colors.primary}/></View>
      <AppText size={23} weight="700">{recording?'Listening to you…':'Ready when you are'}</AppText>
      <AppText color="secondary" style={{textAlign:'center'}}>Let's talk about your weekend. Speak naturally — mistakes are part of learning.</AppText>
      <View style={{flexDirection:'row',gap:5,alignItems:'center',height:40}}>{Array.from({length:19},(_,i)=><View key={i} style={{width:4,height:recording?10+((i*17+elapsed*7)%25):5,backgroundColor:theme.colors.primary,borderRadius:5,opacity:recording?1:.35}}/>)}</View>
      <AppText color="secondary" size={12}>{recording?'00:12 · Demo recording state':'Tap the microphone to start'}</AppText>
    </View>
    <View style={{gap:12}}>
      <Button title={recording?'End practice':'🎙  Start speaking'} onPress={()=>{setRecording(!recording);setElapsed(elapsed+1);}}/>
      <AppText size={11} color="secondary" style={{textAlign:'center'}}>UI prototype only. Microphone capture and real-time AI are not connected.</AppText>
    </View>
  </View></Screen>;
}

export function Progress({openScreen}:Props) {
  const {theme}=useTheme();
  const skills=[['Speaking',78],['Listening',70],['Reading',68],['Writing',72]];
  return <ScrollView contentContainerStyle={{padding:20,paddingBottom:30}}>
    <Header title="Your progress" subtitle="Small steps add up to real growth."/>
    <Card style={{alignItems:'center',gap:8,paddingVertical:22}}>
      <View style={{width:126,height:126,borderRadius:63,borderWidth:10,borderColor:theme.colors.primary,alignItems:'center',justifyContent:'center'}}><AppText size={30} weight="700">72%</AppText><AppText color="secondary" size={11}>Overall</AppText></View>
      <AppText size={20} weight="700">B1 · Intermediate</AppText><AppText color="secondary" size={12}>Estimated learning level</AppText>
    </Card>
    <Section title="Skill progress"/>
    {skills.map(([name,val])=><View key={name as string} style={{marginBottom:17,gap:7}}><View style={{flexDirection:'row',justifyContent:'space-between'}}><AppText weight="600">{name}</AppText><AppText color="secondary">{val}%</AppText></View><ProgressBar value={val as number}/></View>)}
    <Section title="Learning activity"/>
    <Card style={{gap:12}}><View style={{flexDirection:'row',justifyContent:'space-between'}}><AppText weight="700">This week</AppText><AppText color="secondary" size={12}>4h 20m</AppText></View><View style={{height:110,flexDirection:'row',alignItems:'flex-end',justifyContent:'space-around'}}>{[42,65,52,82,95,34,58].map((h,i)=><View key={i} style={{alignItems:'center',gap:7}}><View style={{width:22,height:h,backgroundColor:theme.colors.primary,borderRadius:7,opacity:i===4?1:.55}}/><AppText color="secondary" size={10}>{['M','T','W','T','F','S','S'][i]}</AppText></View>)}</View></Card>
    <Section title="Assessment" action="View details" onAction={()=>openScreen('Assessment')}/>
    <Button title="Take a skill assessment" onPress={()=>openScreen('Assessment')}/>
  </ScrollView>;
}

export function Profile({openScreen,onLogout}:Props & {onLogout:()=>void}) {
  const {theme,mode,setMode}=useTheme();
  const rows=[['person-outline','Edit profile'],['book-outline','Learning preferences'],['card-outline','Subscription'],['notifications-outline','Notifications'],['shield-checkmark-outline','Privacy and data'],['language-outline','Language and accessibility'],['help-circle-outline','Help and support']];
  return <ScrollView contentContainerStyle={{padding:20,paddingBottom:30}}>
    <Header title="Profile" subtitle="Your account and learning preferences."/>
    <Card style={{alignItems:'center',paddingVertical:22,gap:7}}>
      <View style={{width:76,height:76,borderRadius:38,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center'}}><AppText size={26} weight="700" color={theme.colors.primary}>A</AppText></View>
      <AppText size={20} weight="700">Alex Morgan</AppText><AppText color="secondary" size={12}>alex@example.com · B1 Intermediate</AppText>
      <View style={{backgroundColor:theme.colors.primarySoft,paddingHorizontal:13,paddingVertical:6,borderRadius:30,marginTop:4}}><AppText color={theme.colors.primary} weight="700" size={12}>FREE PLAN</AppText></View>
    </Card>
    <Section title="Appearance"/>
    <Card style={{gap:12}}>
      {(['system','light','dark'] as ThemeMode[]).map(m=><Pressable key={m} onPress={()=>setMode(m)} style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:5}}>
        <AppText weight="600">{m==='system'?'System default':m==='light'?'Light mode':'Dark mode'}</AppText><Ionicons name={mode===m?'radio-button-on':'radio-button-off'} size={20} color={mode===m?theme.colors.primary:theme.colors.textTertiary}/>
      </Pressable>)}
    </Card>
    <Section title="Account"/>
    {rows.map(r=><Card key={r[1]} onPress={()=>openScreen(r[1])} style={{marginBottom:9,paddingVertical:14,flexDirection:'row',alignItems:'center',gap:12}}><Ionicons name={r[0] as any} size={20} color={theme.colors.primary}/><View style={{flex:1}}><AppText weight="600">{r[1]}</AppText></View><Ionicons name="chevron-forward" size={17} color={theme.colors.textTertiary}/></Card>)}
    <Button title="Sign out" variant="secondary" onPress={onLogout} style={{marginTop:12}}/>
    <AppText color="secondary" size={11} style={{textAlign:'center',marginTop:18}}>LERIVO · Version 1.0.0</AppText>
  </ScrollView>;
}

export function Detail({title,onBack}: {title:string;onBack:()=>void}) {
  const {theme}=useTheme();
  const [done,setDone]=useState(false);
  return <Screen><ScrollView contentContainerStyle={{padding:22,paddingTop:34}}>
    <Pressable onPress={onBack} style={{marginBottom:24}}><AppText color={theme.colors.primary}>← Back</AppText></Pressable>
    <AppText size={26} weight="700">{title}</AppText>
    <AppText color="secondary" style={{marginTop:8,marginBottom:24}}>Explore this part of your LERIVO learning journey.</AppText>
    <Card style={{gap:12}}>
      <View style={{width:58,height:58,borderRadius:16,backgroundColor:theme.colors.primarySoft,alignItems:'center',justifyContent:'center'}}><Ionicons name="sparkles-outline" size={28} color={theme.colors.primary}/></View>
      <AppText size={18} weight="700">Learn with confidence</AppText>
      <AppText color="secondary">A focused experience with practical examples, guided practice and clear feedback.</AppText>
      <ProgressBar value={done?100:35}/>
      <Button title={done?'Completed ✓':'Mark as completed'} onPress={()=>setDone(true)}/>
    </Card>
  </ScrollView></Screen>;
}
