import { useTr, useLang } from "@/lib/i18n";
import { worksJobCount, type FirmDeal } from "@/lib/sim/engine";
import {
  asHomebuild,
  asPolice,
  asTaxBand,
  asWorksOffice,
  crewsSummary,
  homebuildCrews,
  asCulture,
  cultureCost,
  cultureCrews,
  cultureYearOf,
  CULTURE,
  WORKS_OFFICE,
  worksOfficeCost,
  BRACKET_RATES,
  dealOf,
  homebuildCost,
  homePrice,
  housingPressure,
  LEVY_TAKE,
  OFFRAMP_TAKE,
  POLICE,
  policeStaffFactor,
  retrainRestartCost,
  retrainSetupCost,
  retrainWasBuilt,
  pollutionIndex,
  programCosts,
  publicHires,
  PUBLIC_JOB_OVERHEAD,
  rentPain,
  taxBrackets,
  type Gates,
  type Ledger,
  type Policies,
} from "@/lib/sim/engine";
import { formatInt, formatMarks } from "@/lib/sim/format";
import { BandGroup, Choice, ChoiceGroup, ToggleRow } from "./policy-controls";
import {
  BRACKET_CHOICES,
  BRACKET_OF,
  HOMEBUILD_CHOICES,
  INDUSTRY_DETAIL,
  POLICE_CHOICES,
  PUBLIC_HIRING_CHOICES,
  TECH_DETAIL,
  WORKS_OFFICE_CHOICES,
} from "./policy-options";
import { DemandRow, Outlay } from "./policy-parts";
import { SupportControls } from "./support-controls";
import { asHiring, displacedWorkers, publicPay } from "./policy-helpers";
export function PolicyList({
  ledger,
  costs,
  onPolicy,
}: {
  ledger: Ledger;
  costs: ReturnType<typeof programCosts>;
  onPolicy: <K extends keyof Policies>(key: K, value: Policies[K]) => void;
}) {
  const tr = useTr();
  const lang = useLang();
  const bands = taxBrackets(ledger.policies);
  const taxAnger = ledger.unrest.taxAnger ?? 0;
  const pollution = pollutionIndex(ledger);
  const homebuild = asHomebuild(ledger.policies.homebuild);
  const culture = asCulture(ledger.policies.culture);
  const cultureNow = cultureYearOf(ledger.policies, ledger.migration);
  const worksOffice = asWorksOffice(ledger.policies.worksOffice);
  const cola = (ledger.priceIndex ?? 100) / 100;
  const crewsNow = crewsSummary(ledger);
  const price = homePrice(ledger);
  const machineBuilders = ledger.techs.housing?.on === true;
  const gates = ledger.policies.gates;
  const displacedNow = displacedWorkers(ledger);
  const publicWage = publicPay(ledger);
  const someCost =
    publicHires("some", displacedNow, ledger.population) * publicWage * PUBLIC_JOB_OVERHEAD;
  const hiringCost =
    ledger.hasClosedYear && ledger.spend.publicJobs > 0
      ? ledger.spend.publicJobs
      : publicHires(asHiring(ledger.policies.publicHiring), displacedNow, ledger.population) *
        publicWage *
        PUBLIC_JOB_OVERHEAD;
  return (
    <div className="flex flex-col gap-4" data-nav-target="policy">
      <section className="flex flex-col gap-3" data-testid="income-tax" data-nav-target="policy.income-tax">
        <h3 className="text-base font-semibold">{tr("Income tax")}</h3>
        {BRACKET_CHOICES.map(([key, label]) => (
          <BandGroup
            key={key}
            label={label}
            navTarget={key === "taxRich" ? "policy.income-tax.high" : key === "tax" ? "policy.income-tax.middle" : "policy.income-tax.low"}
            value={bands[BRACKET_OF[key]]}
            detail={(band) => `${Math.round(BRACKET_RATES[BRACKET_OF[key]][band] * 100)}%`}
            onPick={(band) => onPolicy(key, band)}
          />
        ))}
        <p className="text-sm text-muted-foreground" data-testid="tax-note">
          {tr(
            "Middle-income residents pay most of the income tax and are angriest when it rises. Taxing low-income households brings in little but hurts stability most and pushes more people to look for work. High-income earners pay a lot and protest little, but kept high for years, top earners and investors slowly leave. Any raise costs stability the year it lands; the anger fades over two or three years. Cuts win only a small bump.",
          )}
          {taxAnger >= 1
            ? " " + tr(`Anger from the last raise still costs about ${taxAnger.toFixed(1)} points a year.`)
            : ""}
        </p>
      </section>

      <section className="flex flex-col gap-3" data-testid="industry-tax" data-nav-target="policy.industry-tax">
        <h3 className="text-base font-semibold">{tr("Industry taxes")}</h3>
        <BandGroup
          label="Heavy industry and polluters"
          navTarget="policy.industry-tax.heavy"
          value={asTaxBand(ledger.policies.taxHeavy)}
          detail={(band) => INDUSTRY_DETAIL[band]}
          onPick={(band) => onPolicy("taxHeavy", band)}
        />
        <BandGroup
          label="Commerce and shops"
          navTarget="policy.industry-tax.commerce"
          value={asTaxBand(ledger.policies.taxCommerce)}
          detail={(band) => INDUSTRY_DETAIL[band]}
          onPick={(band) => onPolicy("taxCommerce", band)}
        />
        <BandGroup
          label="Tech and AI firms"
          navTarget="policy.industry-tax.tech"
          value={asTaxBand(ledger.policies.taxTech)}
          detail={(band) => TECH_DETAIL[band]}
          onPick={(band) => onPolicy("taxTech", band)}
        />
        <p className="text-sm text-muted-foreground" data-testid="industry-note">
          {tr(
            `A high polluter tax cleans the air (pollution ${Math.round(pollution)}), which lifts health and stability and brings in green revenue, but some factories close or leave. Commerce taxed high closes shops. Tech taxed high slows AI investment and automation; it stacks with the firm deal`,
          )}
          {tr(
            dealOf(ledger.policies) === "levy"
              ? ", and the AI levy is on"
              : dealOf(ledger.policies) === "offramp"
                ? ". Firms are funding the off-ramp, so adoption is not slowed"
                : ", and the AI levy is off",
          )}
          .
        </p>
      </section>

      <ChoiceGroup label="Gates" navTarget="policy.gates">
        {(
          [
            ["open", "Open", "More arrivals"],
            ["steady", "Steady", "Opening rule"],
            ["tight", "Tight", "Slower growth"],
          ] as const
        ).map(([id, title, detail]) => (
          <Choice
            key={id}
            pressed={gates === id}
            title={title}
            detail={detail}
            onClick={() => onPolicy("gates", id as Gates)}
          />
        ))}
      </ChoiceGroup>
      <p className="-mt-2 text-sm text-muted-foreground" data-testid="housing-note">
        {tr(
          `Opening the gates strains the city first: newcomers look for work right away, so unemployment rises and stability dips for the first two years. The hiring they bring arrives from the third year. Homes are ${Math.round(housingPressure(ledger) * 100)}% full`,
        )}
        {tr(
          housingPressure(ledger) > 1
            ? ". The city is crowded: rents climb and stability suffers until builders catch up."
            : ". Above 100%, crowding and rents hurt stability.",
        )}
      </p>

      <ChoiceGroup label="Home building" navTarget="policy.homebuild">
        {HOMEBUILD_CHOICES.map(([id, title]) => (
          <Choice
            key={id}
            pressed={homebuild === id}
            title={title}
            detail={
              id === "off"
                ? "Builders only · 0 crews"
                : lang === "es"
                  ? `${formatMarks(homebuildCost({ homebuild: id }, ledger.population, ledger.techs) * cola)}/año · ${homebuildCrews({ homebuild: id })} cuadrilla${homebuildCrews({ homebuild: id }) === 1 ? "" : "s"}`
                  : `${formatMarks(homebuildCost({ homebuild: id }, ledger.population, ledger.techs) * cola)}/yr · ${homebuildCrews({ homebuild: id })} crew${homebuildCrews({ homebuild: id }) === 1 ? "" : "s"}`
            }
            onClick={() => onPolicy("homebuild", id)}
          />
        ))}
      </ChoiceGroup>
      <p className="-mt-2 text-sm text-muted-foreground" data-testid="home-price-note">
        {tr(
          `Home prices stand at ${Math.round(price)} (census year 100). They climb when arrivals outrun new homes; above about 106, rent pain costs stability and makes protests likelier`,
        )}
        {rentPain(price) > 0 ? tr(` (now about ${rentPain(price).toFixed(1)} points a year)`) : ""}.{" "}
        {tr("City home building adds homes every year.")}{" "}
        {tr(
          machineBuilders
            ? "Site machines are on: prefab and robot builders make it about half the cost and half again as fast."
            : "Automating Housing (prefab and robot builders) makes it cheaper and faster.",
        )}
      </p>

      <ChoiceGroup label="Culture & Leisure" navTarget="policy.culture">
        {(["off", "some", "big"] as const).map((id) => {
          const setup = id === "off" ? 0 : CULTURE[id].setupYears;
          return (
            <Choice
              key={id}
              pressed={culture === id}
              title={id === "off" ? "Off" : CULTURE[id].name}
              detail={
                id === "off"
                  ? "No program"
                  : `${formatMarks(cultureCost({ culture: id }, ledger.population) * cola)}/yr · ${setup === 1 ? "1 crew to start" : `1 crew × ${setup} yr to start`}`
              }
              onClick={() => onPolicy("culture", id)}
            />
          );
        })}
      </ChoiceGroup>
      <p className="-mt-2 text-sm text-muted-foreground" data-testid="culture-note">
        {tr(
          "Parks, arts, tourism, and events are paid for by the city and staffed by city workers. A Build crew is only needed to get a program started: Parks & Arts takes 1 crew in its first year, the Cultural Hub 1 crew in each of its first 2 years. After that, upkeep is money only. The benefit grows while the program is being set up. Parks & Arts draws up to 0.25% more people a year and the Cultural Hub up to 0.50%, while stability is at least 65. If the city cannot pay the upkeep, the program lapses.",
        )}
        {culture !== "off"
          ? " " +
            tr(`Now: ${CULTURE[culture].name}, ${Math.round(cultureNow.ramp * 100)}% of its full effect`) +
            tr(cultureNow.crews > 0 ? ", being set up (1 Build crew this year)" : ", upkeep only") +
            "."
          : ""}
      </p>

      <ChoiceGroup label="Public works office" navTarget="policy.works-office">
        {WORKS_OFFICE_CHOICES.map(([id, title]) => {
          const officeCost = worksOfficeCost({ worksOffice: id }, ledger.population) * cola;
          const extraCrews = WORKS_OFFICE[id].crews;
          return (
            <Choice
              key={id}
              pressed={worksOffice === id}
              title={title}
              detail={
                extraCrews === 0
                  ? "Base crews · no extra cost"
                  : `+${extraCrews} crews · ${formatMarks(officeCost)}/yr`
              }
              onClick={() => onPolicy("worksOffice", id)}
            />
          );
        })}
      </ChoiceGroup>
      <p className="-mt-2 text-sm text-muted-foreground" data-testid="works-office-note">
        {tr(
          `Hires more engineers and project teams so your city can build several plants at once without overruns or delays. You have ${crewsNow.available} Build crews now (${crewsNow.used} in use).`,
        )}
      </p>

      <ChoiceGroup label="Police" navTarget="policy.police">
        {POLICE_CHOICES.map(([id, title, detail]) => (
          <Choice
            key={id}
            pressed={asPolice(ledger.policies.police) === id}
            title={title}
            detail={`${detail} · ${formatMarks(ledger.population * POLICE[id].perCapita * Math.max(ledger.wageScale ?? 1, 0.2))}`}
            onClick={() => onPolicy("police", id)}
          />
        ))}
      </ChoiceGroup>
      <p className="-mt-2 text-sm text-muted-foreground" data-testid="police-note">
        {tr(
          "Each time stability falls past another 5-point line below 70, a protest wave breaks out: road blockades and looting. Strong police end waves sooner and do less damage, but cost more and people resent a heavy hand. A thin force saves money and lets waves run longer.",
        )}
      </p>
      <p className="-mt-2 text-sm text-muted-foreground" data-testid="police-jobs-note">
        {(() => {
          const level = asPolice(ledger.policies.police);
          const law = ledger.sectors.find((sector) => sector.id === "law")?.employed ?? 0;
          const factor = policeStaffFactor(level);
          const word = level === "strong" ? "Strong" : level === "low" ? "Low" : "Normal";
          return (
            <>
              {tr(`Police are paid jobs: Law & police employs about ${formatInt(law)} people now.`)}{" "}
              {tr(`${tr(word)} staffing is ${Math.round(factor * 100)}% of the normal force`)}
              {level === "strong"
                ? tr(", so more officers earn wages and fewer people need the stipend.")
                : level === "low"
                  ? tr(", so fewer officers are on the payroll and more people may need the stipend.")
                  : "."}{" "}
              {tr("Their wages are spent in town.")}
            </>
          );
        })()}
      </p>

      <SupportControls ledger={ledger} onPolicy={onPolicy} />

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <ToggleRow
          title="Public works"
          navTarget="policy.works"
          detail={tr(`Adds about ${formatInt(worksJobCount(ledger.population))} construction and care jobs and +2 Build crews. Costs about ${formatMarks(costs.works)} crypto coins.`)}
          on={ledger.policies.works}
          onToggle={() => onPolicy("works", !ledger.policies.works)}
        />
        <ToggleRow
          title="Retraining"
          navTarget="policy.retrain"
          detail={
            tr(
              "Does not stop the first layoffs. Over several years it opens jobs in services, health, and education, and it brings people back into the workforce when the stipend or dividend keeps them out. Upkeep about " +
                formatMarks(costs.retrain) +
                " a year.",
            ) +
            " " +
            (ledger.policies.retrain
              ? (ledger.spend.retrainSetup ?? 0) > 0
                ? tr("Setup paid last year: " + formatMarks(ledger.spend.retrainSetup ?? 0) + ".")
                : tr("Already set up.")
              : tr(
                  (retrainWasBuilt(ledger.migration, ledger.enacted) ? "Restarting costs " : "Setting it up costs ") +
                    formatMarks(
                      retrainWasBuilt(ledger.migration, ledger.enacted)
                        ? retrainRestartCost(ledger.population)
                        : retrainSetupCost(ledger.population),
                    ) +
                    " once.",
                ))
          }
          on={ledger.policies.retrain}
          onToggle={() => onPolicy("retrain", !ledger.policies.retrain)}
        />
        <ToggleRow
          title="Wage floor"
          navTarget="policy.wage-floor"
          detail="Holds pay up. Private sectors hire a little less."
          on={ledger.policies.wageFloor}
          onToggle={() => onPolicy("wageFloor", !ledger.policies.wageFloor)}
          last
        />
      </div>
      <ChoiceGroup label="Public hiring for displaced workers" navTarget="policy.public-hiring">
        {PUBLIC_HIRING_CHOICES.map(([id, title]) => (
          <Choice
            key={id}
            pressed={asHiring(ledger.policies.publicHiring) === id}
            title={title}
            detail={
              id === "off"
                ? "No extra jobs"
                : `~${formatInt(publicHires(id, displacedNow, ledger.population))} jobs`
            }
            onClick={() => onPolicy("publicHiring", id)}
          />
        ))}
      </ChoiceGroup>
      <p className="-mt-2 text-sm text-muted-foreground">
        {tr(
          "Health, schools, and city hall hire people AI pushed out. Unemployment looks lower, but the city pays every one of those wages, every year.",
        )}{" "}
        {asHiring(ledger.policies.publicHiring) !== "off"
          ? tr(`About ${formatMarks(hiringCost)} a year at today's pay.`)
          : tr(`Some would cost about ${formatMarks(someCost)} a year.`)}
      </p>
      <ChoiceGroup label="What firms do about the jobs their AI takes" navTarget="policy.firm-deal">
        {(
          [
            ["handsOff", "Hands off", "Full pace. Firms keep the profit. The jobs cliff is yours."],
            [
              "levy",
              "Levy",
              tr(`Half pace. They pay ${Math.round(LEVY_TAKE * 100)}% more tax on machine profit.`),
            ],
            [
              "offramp",
              "They pay the off-ramp",
              tr(`${Math.round(OFFRAMP_TAKE * 100)}% of machine profit goes to retraining and a dividend. Pace stays full. Not from the reserve.`),
            ],
          ] as const
        ).map(([id, title, detail]) => (
          <Choice
            key={id}
            pressed={dealOf(ledger.policies) === id}
            title={title}
            detail={detail}
            onClick={() => onPolicy("firmDeal", id as FirmDeal)}
          />
        ))}
      </ChoiceGroup>
      <fieldset className="mt-4" data-nav-target="policy.ownership">
        <legend className="mb-2 text-sm font-medium text-muted-foreground">
          {tr("Who owns the machine profits")}
        </legend>
        <div className="flex flex-col gap-2">
          {(
            [
              ["firms", "Firms", "Owners keep the profit. The city taxes a slice."],
              ["city", "City", "The treasury takes a large share and can build with it."],
              ["citizens", "Residents", "Paid out as a dividend that grows with the machines."],
            ] as const
          ).map(([id, title, detail]) => (
            <button
              key={id}
              type="button"
              aria-pressed={ledger.policies.ownership === id}
              className={`min-h-14 rounded-xl border px-4 py-3 text-left ${ledger.policies.ownership === id ? "border-accent bg-elevated" : "border-border bg-card"}`}
              onClick={() => onPolicy("ownership", id)}
            >
              <span className="block text-base font-semibold">{tr(title)}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{tr(detail)}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {ledger.hasClosedYear ? <DemandRow ledger={ledger} /> : null}
      {ledger.hasClosedYear ? <Outlay ledger={ledger} /> : null}
    </div>
  );
}
