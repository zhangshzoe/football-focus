import BasketballLedger from '../BasketballLedger';
import './ledger.css';
import './photo-intake.css';

export default function BasketballLedgerPage() { return <><nav className="bl-sport-nav" aria-label="实购台账"><a href="/actual-purchases">足球实购</a><a href="/basketball/actual-purchases" aria-current="page">篮球实购</a></nav><BasketballLedger/></>; }
