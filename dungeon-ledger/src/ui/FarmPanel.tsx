import { useState } from 'react';
import { Sprout, FlaskConical } from './pixelIcons';
import { CROP_DEFS, PROVISIONAL_CONFIG as C } from '../shared/config';
import type { CropType, FarmPlot } from '../shared/types';
import { Balance, gold, Heading, Meter, num, ActiveSection, useRoom, type UI } from './common';

function Plot({ plot: p, index, send, state: s }: UI & { plot: FarmPlot; index: number }) {
  const [cropType, setCrop] = useState<CropType>('shadow_moss');
  const plotId = p.id,
    def = CROP_DEFS[cropType];
  return (
    <article className="entry">
      <div className="line">
        <b>
          区画 {index + 1} ・{' '}
          {p.cropType ? CROP_DEFS[p.cropType].name + ' 品種等級' + p.strainGrade : '未作付'}
        </b>
        土壌 {num(p.soilQuality)} / 100
      </div>
      <Meter value={p.soilQuality} max={100} color="var(--mint)" />
      <div className="row actions">
        <button
          disabled={s.materials.ration_scraps < C.farmSoilImproveCompostCost}
          onClick={() => send({ type: 'IMPROVE_PLOT_SOIL', plotId, useCompost: true })}
        >
          堆肥 ・ 食べ残し資材 ×{C.farmSoilImproveCompostCost}
        </button>
        <button onClick={() => send({ type: 'IMPROVE_PLOT_SOIL', plotId, useCompost: false })}>
          肥料 {gold(C.farmSoilImproveCashCost)}
        </button>
      </div>
      {p.cropType ? (
        <>
          <div className="line actions">
            生育 {p.daysGrown} / {p.daysRequired} 日
            <button
              className="accent"
              disabled={!p.readyToHarvest}
              onClick={() => send({ type: 'HARVEST_PLOT', plotId })}
            >
              収穫
            </button>
          </div>
          <Meter value={p.daysGrown} max={p.daysRequired} />
        </>
      ) : (
        <div className="row actions">
          <select
            value={cropType}
            aria-label="販売用作物"
            onChange={(e) => setCrop(e.target.value as CropType)}
          >
            {Object.values(CROP_DEFS).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ・ 土壌{c.minSoilQuality}以上 ／ {c.daysRequired}日
              </option>
            ))}
          </select>
          <button
            disabled={p.soilQuality < def.minSoilQuality}
            onClick={() => send({ type: 'PLANT_CROP', plotId, cropType })}
          >
            作付 {gold(def.seedCost)}
          </button>
        </div>
      )}
    </article>
  );
}

export function FarmPanel(ui: UI) {
  const {
    state: { farm, materials },
    send,
  } = ui;
  const { focus } = useRoom();
  const index = Math.min(farm.maxPlots - 1, Number(focus));
  const plot = farm.plots[index];
  return (
    <ActiveSection
      pages={{
        区画: (
          <section className="panel pad">
            <Heading
              aside={
                <small>
                  {farm.plots.length} / {farm.maxPlots} 区画
                </small>
              }
            >
              <Sprout />
              販売用作物
            </Heading>
            <small>食べ残し資材　{materials.ration_scraps}</small>
            {plot ? (
              <Plot {...ui} plot={plot} key={plot.id} index={index} />
            ) : (
              <p>
                区画 {index + 1} は未開拓です。区画 {farm.plots.length + 1} から順に開拓します。
              </p>
            )}
            <div className="line entry">
              <button
                className={!plot ? 'accent' : ''}
                disabled={farm.plots.length >= farm.maxPlots}
                onClick={() => {
                  send({ type: 'UNLOCK_FARM_PLOT' });
                }}
              >
                区画を開拓 {gold(C.farmPlotUnlockCost)}
              </button>
              維持 {gold(C.farmPlotDailyUpkeep)}/日・区画
            </div>
          </section>
        ),
        品種改良: (
          <section className="panel pad">
            <Heading>
              <FlaskConical />
              品種改良
            </Heading>

            {Object.values(CROP_DEFS).map((c) => (
              <div className="line entry" key={c.id}>
                <div>
                  <b>{c.name}</b>
                  <p>品種等級 {farm.strainGrades[c.id]}</p>
                </div>
                <button onClick={() => send({ type: 'BREED_CROP', cropType: c.id })}>
                  改良 {gold(C.farmBreedCost)}
                </button>
              </div>
            ))}
          </section>
        ),
        収支: (
          <section className="panel pad">
            <Heading aside={<small>{farm.plots.length} 区画</small>}>農園収支</Heading>
            <Balance data={farm} />
            <div className="line">
              維持費 <b>{gold(farm.plots.length * C.farmPlotDailyUpkeep)} / 日</b>
            </div>
          </section>
        ),
      }}
    />
  );
}
