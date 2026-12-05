export default function ArchiveNavLink({active=false}:{active?:boolean}){
  return <><a className={active?"active":undefined} aria-current={active?"page":undefined} href="/prediction-archive"><span aria-hidden="true">▤</span><b>盘后回溯</b></a><a href="/actual-purchases"><span aria-hidden="true">▣</span><b>实购台账</b></a><a href="/basketball/actual-purchases"><span aria-hidden="true">▣</span><b>篮球实购</b></a></>;
}
