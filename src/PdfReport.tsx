/// <reference types="vite/client" />
import React from 'react'
import {Document, Page, Text, View, Font, StyleSheet, pdf} from '@react-pdf/renderer'
import {type Entry, title,interviewType} from './model'
import {participantFeedback, sourcesFor, evaluationGroups, safeFileName, sourceDescription, textValue} from './feedback'
Font.register({family:'Nanum',src:import.meta.env.BASE_URL+'fonts/NanumGothic-Regular.ttf'})
Font.registerHyphenationCallback(word=>[word])
const styles=StyleSheet.create({page:{fontFamily:'Nanum',fontSize:10,lineHeight:1.6,paddingTop:44,paddingBottom:55,paddingHorizontal:45,color:'#182231'},title:{fontSize:20,color:'#13559e',marginBottom:15},heading:{fontSize:14,color:'#13559e',marginTop:16,marginBottom:7},sub:{fontSize:11,color:'#13559e',marginTop:8},text:{marginBottom:5},muted:{color:'#64748b',marginBottom:5},footer:{position:'absolute',top:12,left:45,right:45,textAlign:'center',color:'#64748b',fontSize:9}})
const value=(v:unknown)=>textValue(v)||'정보 없음'
function Participant({entry,participantId}:{entry:Entry,participantId:string}) { const p=entry.report.participants.find(x=>x.participantId===participantId);const feedback=participantFeedback(entry,participantId), sources=sourcesFor(entry,participantId), loose=entry.report.evaluations.filter(e=>e.participantId===participantId&&(!e.questionId||!entry.report.questions.some(q=>q.questionId===e.questionId)));return <><Text style={styles.heading}>{p?.name || '이름 없음'} · 개인 평가</Text><Text style={styles.muted}>이 평가는 모의면접 분석이며 공식 채점이나 채용 결과가 아닙니다.</Text><Text style={styles.heading} minPresenceAhead={35}>종합 평가</Text><Text style={styles.text}>{entry.report.evaluations.filter(e=>e.participantId===participantId).map(e=>textValue(e.overall)).filter(Boolean).join('\n')||'종합 평가 없음'}</Text>{loose.map((e,i)=><View key={i}><Text style={styles.sub}>질문 미연결 평가</Text>{evaluationGroups(e,entry).map(group=><View key={group.label}><Text style={styles.sub} minPresenceAhead={30}>{group.label}</Text>{group.lines.map((line,j)=><Text key={j} style={styles.text}>{line}</Text>)}</View>)}</View>)}{feedback.map(({question,utterances,evaluations},i)=><View key={question.questionId}><Text style={styles.heading} minPresenceAhead={55}>{i+1}. {question.text}</Text><Text style={styles.muted}>{textValue(question.type)||'미분류'}</Text><Text style={styles.sub}>전사본 답변</Text><Text style={styles.text}>{utterances.length?utterances.map(u=>u.text).join('\n'):'연결된 발언 없음'}</Text>{evaluations.length===0?<Text>평가 없음</Text>:evaluations.map((e,j)=><View key={j}>{evaluationGroups(e,entry).map(group=><View key={group.label}><Text style={styles.sub} minPresenceAhead={30}>{group.label}</Text>{group.lines.map((line,k)=><Text key={k} style={styles.text}>{line}</Text>)}</View>)}<Text style={styles.muted}>근거 검증 상태: {textValue(e.verificationStatus)||'미검증'}</Text></View>)}</View>)}<Text style={styles.heading}>참고문헌</Text>{sources.length?sources.map((s,i)=><Text key={i} style={styles.text}>{sourceDescription(s)} {s.pages ? `· ${value(s.pages)}쪽` : ''} · {s.verified===true?'분석자 입력상 확인됨 (앱 미검증)':'미검증'}</Text>):<Text>연결된 참고문헌 없음</Text>}</> }
export function PDFDocument({entry,participants}:{entry:Entry,participants:string[]}) {return <Document title={title(entry)}><Page size="A4" style={styles.page} wrap><View fixed style={styles.footer}><Text render={({pageNumber,totalPages})=>`${pageNumber} / ${totalPages}`}> </Text></View><Text style={styles.title}>{title(entry)}</Text><Text style={styles.text}>{entry.report.session.date} · {interviewType(entry.report)}면접 · {entry.report.session.hospital||'병원 미입력'}</Text>{participants.map(id=><Participant key={id} entry={entry} participantId={id}/>)}</Page></Document>}
export async function downloadPdf(entry:Entry,ids:string[]) {const blob=await pdf(<PDFDocument entry={entry} participants={ids}/>).toBlob(); const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;const name=ids.length===1?entry.report.participants.find(p=>p.participantId===ids[0])?.name||'응시자':'전체면접';a.download=safeFileName(`${entry.report.session.date}_${name}_${title(entry)}_피드백`)+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}

export function GrowthPDFDocument({personName,personId,entries}:{personName:string,personId:string,entries:Entry[]}) {
  const sorted=[...entries].sort((a,b)=>b.report.session.date.localeCompare(a.report.session.date))
  return (
    <Document title={`${personName} 누적 성장 리포트`}>
      <Page size="A4" style={styles.page} wrap>
        <View fixed style={styles.footer}>
          <Text render={({pageNumber,totalPages})=>`${pageNumber} / ${totalPages}`}> </Text>
        </View>
        <Text style={styles.title}>{personName} · 모의면접 누적 성장 리포트</Text>
        <Text style={styles.muted}>총 {sorted.length}회 참여 · 모의면접 자체 기록이며 공식 채점이나 채용 예측이 아닙니다.</Text>
        {sorted.map((entry, idx)=>{
          const pids=Object.entries(entry.links).filter(([k,v])=>v===personId && entry.report.participants.find(p=>p.participantId===k)?.role!=='면접관').map(([k])=>k)
          if(pids.length===0) return null
          return (
            <View key={entry.report.reportId} style={{marginTop:12}}>
              <Text style={styles.heading} minPresenceAhead={50}>{idx+1}. {title(entry)} ({entry.report.session.date})</Text>
              <Text style={styles.muted}>{interviewType(entry.report)}면접 · {entry.report.session.hospital||'병원 미입력'}</Text>
              {pids.map(pid=><Participant key={pid} entry={entry} participantId={pid}/>)}
            </View>
          )
        })}
      </Page>
    </Document>
  )
}

export async function downloadGrowthPdf(personName:string,personId:string,entries:Entry[]) {
  const blob=await pdf(<GrowthPDFDocument personName={personName} personId={personId} entries={entries}/>).toBlob()
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url
  a.download=safeFileName(`${personName}_모의면접_누적성장리포트`)+'.pdf'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

