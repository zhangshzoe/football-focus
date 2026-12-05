import ActualPurchases from "../components/ActualPurchases";
import "./actual-purchases.css";

export default function Page() {
  return <main className="view-actual-purchases"><nav className="actual-navigation" aria-label="足球页面"><a href="/matches">今日比赛</a><a href="/recommendations">今日推荐</a><a href="/prediction-archive">盘后回溯</a><a href="/actual-purchases" aria-current="page">实购台账</a></nav><ActualPurchases /></main>;
}
