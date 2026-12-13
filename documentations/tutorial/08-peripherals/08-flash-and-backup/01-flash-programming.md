---
title: 解锁、页擦除与半字编程
description: 程序运行时怎样往 Flash 里再写东西。这一页讲 FPEC 的解锁序列、为什么写之前必须擦、为什么一次只能写半个字，以及擦写进行时取指被停下的来龙去脉，寄存器逐个认过，HAL 的做法拿反汇编核过。
chapter: 8
order: 1
tags:
  - blue-pill
  - flash
difficulty: intermediate
---

# 解锁、页擦除与半字编程

本章从这一页起就算选读了，您前面沿着从开发环境、工具链、处理器、内存到链接运行时的路线一路走完，能读、能跑、能调的位置已经站住了，后面的外设各章您按需要挑着读也行，跳过它们也不会碍着您的主线。要是您决定接着往下走，这一页回答的问题是这样几样：程序自己在跑的时候，咱们怎样往 Flash 里再写一点东西进去，为什么写之前必须擦，为什么一次只能写半个字，还有写的时候取指会怎么样。至于参数记录是怎么做到掉电可恢复的，下一页[参数块的掉电可恢复](./02-parameter-record)拿这一页的机制当零件用。

## 把地形认回来

[内存站的 Flash 地形那一页](../../03-memory/03-memory-physics/01-flash-terrain)咱们量过这块存储的门牌，您编译出来的每一条指令都住在 0x08000000 起头的主存储块里。咱们这块 STM32F103C8T6 属于中容量器件，RM0008（STM32F101xx 到 107xx 的参考手册）的嵌入式 Flash 一节写明了它的划分，一共 128 页的容量，每页管着 1 Kbyte 的地盘，咱们这颗芯片只装了前 64 页，加起来是给咱们 64 Kbyte<RefLink id="1" preview="RM0008 Rev 21, 3.3.3 节，Embedded Flash memory" />。当时那一页只认了地形，有一排寄存器咱们只数了门牌没进门，就是 0x40022000 起头的 Flash 接口寄存器区，咱们这一页要在里面动好几个寄存器，逐个把它们认了。

管读写 Flash 的开关不住在 Flash 的地址空间里，它住的地方是外设区，ST 给管擦写的部件起了名字，它的名字是 FPEC，它的全称是 flash program and erase controller，翻译过来的中文名是 Flash 编程与擦除控制器。PM0075（STM32F10xxx 嵌入式 Flash 编程手册）的说法很清楚，它的组成是七个 32 位寄存器，擦写要的高电压也在片内自己生成，外面不用接什么<RefLink id="2" preview="PM0075 Rev 2, 2.3 节，Flash program and erase controller" />。咱们把这一排寄存器列成表，地址和复位值都按 PM0075 的寄存器一章写，寄存器组的成员顺序咱们拿 CMSIS 头文件里的 FLASH_TypeDef 核过一遍，两边是能对得上的：

| 寄存器 | 偏移 | 咱们这一页用它做什么 |
| --- | --- | --- |
| FLASH_ACR | 0x00 | 读出时的等待档与预取开关，[等待周期那一页](../../03-memory/03-memory-physics/02-wait-states)已经动过它 |
| FLASH_KEYR | 0x04 | 解锁钥匙往这里写，它只写不读 |
| FLASH_OPTKEYR | 0x08 | 选项字节的钥匙，这一页咱们不碰它 |
| FLASH_SR | 0x0C | 状态：忙不忙、擦写完没完、出了什么错 |
| FLASH_CR | 0x10 | 控制：选擦还是选写、启动、上锁 |
| FLASH_AR | 0x14 | 页擦除时往这里写要擦的页地址 |
| FLASH_OBR | 0x1C | 选项字节装进来之后的只读影子 |
| FLASH_WRPR | 0x20 | 写保护选项的只读影子 |

## 为什么写之前必须擦

Flash 的写入只有一种方向，咱们能做的就是把 1 改成 0。您想把某个位从 0 改回 1 的时候，唯一的办法是把整页擦掉，擦除把这一页的 1024 个字节统统恢复成 1，咱们读回来的就是全 0xFF，这是 PM0075 写明的事实<RefLink id="2" preview="PM0075 Rev 2, 2.3 节，Flash program and erase controller" />。编程能做的只有往这些 1 上写 0，往浮栅里注电荷、从浮栅里抽电荷的物理过程，笔者在 PM0075 里没查到原文，所以不敢替手册代言，咱们能从手册拿到的硬限制就是：写只能清 0，要回到 1 得走整页擦除的路。

硬件还替咱们把关。PM0075 的主存储块编程一节写着，FPEC 在写之前会把目标地址读一遍，查它是不是已经擦干净了，要是查出来的不是 0xFFFF，这一次的写就被跳过了，状态寄存器里的 PGERR 位给您报错<RefLink id="3" preview="PM0075 Rev 2, 2.3.3 节，Standard programming" />。唯一的例外是写 0x0000 本身，那等于把已经全 1 的单元全清 0，方向是合法的，硬件照写、也不报错给您看。所以擦除对软件来说不是仪式，您跳过它的话，硬件会当场把您拦下来。

擦除的代价也不小。数据手册（DS5319）的 Flash 存储特性表写着一页 1 Kbyte 的擦除时间在 20 到 40 毫秒之间，写半个字只要 40 到 70 微秒的工夫，一块 Flash 的擦写寿命是 1 万次循环<RefLink id="4" preview="STM32F103x8/xB 数据手册 DS5319 Rev 20, Table 28 与 Table 29" />。1 万次咱们听着挺多，可是您的程序要是每秒记一条日志往同一页写，几天就把它写老了。所以往 Flash 里记东西的程序，都得把擦的次数当成预算来花，咱们能不擦就不擦。

## 锁着的写权限与两把钥匙

复位之后 FPEC 是锁着的，FLASH_CR 在锁着的时候不许写。咱们要动 Flash，那咱们就得亲手往 FLASH_KEYR 按顺序写两个数，钥匙的数在 PM0075 的 2.3.1 节里，KEY1 的值是 0x45670123，KEY2 的值是 0xCDEF89AB<RefLink id="5" preview="PM0075 Rev 2, 2.3.1 与 2.3.2 节，Key values 与 Unlocking" />。钥匙的数看着像随手编出来的，其实是一道留给误写的防线，顺序错了、少了一把钥匙、或者别的代码把别的数写进了 KEYR，FPEC 就立刻重新锁上了，而且这一次它锁到下一次复位为止，中途再写对的钥匙也打不开，总线上同时给您回报一个总线错误。咱们自己用完了也该把门带上，把 FLASH_CR 里的 LOCK 位写回 1，锁就重新上好了，末尾的总览里 HAL_FLASH_Lock 替咱们办的就是这件事。

这套流程咱们拿真代码核过。咱们用仓库自带的固件探针（一个包着 binutils 的探查脚本，下面代码块里的命令就是它）找到 HAL 的 Flash 驱动源文件，又在[黄金模板](../../00-foundations/05-golden-template/)固件里查了一遍符号表，咱们确认了模板本身没链接任何擦写函数，它的符号表里跟 Flash 沾边的只有一个启动文件给的弱符号 FLASH_IRQHandler：

```bash
.dsh/rewrite/tools/firmware_probe.sh path Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_flash.c
.dsh/rewrite/tools/firmware_probe.sh path Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_flash_ex.c
.dsh/rewrite/tools/firmware_probe.sh nm | grep -i flash
```

```output
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_flash.c
/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_flash_ex.c
0800021c W FLASH_IRQHandler
```

所以咱们在草稿目录 `.dsh/rewrite/scratch/08-flash-and-backup/01-flash-programming/flash-app/` 里照黄金模板的工程抄了一份 CMake 工程，写了一个小程序，它调用 HAL 的解锁、擦页、编程三个函数，咱们只把它编译了，烧录是没做过的，编出来拿 objdump（把固件反汇编的工具）反汇编。HAL_FLASH_Unlock 的反汇编咱们整段贴出来，钥匙的两个数就躺在它末尾的字面量池里：

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo && cmake --build build -j4
arm-none-eabi-objdump -d --disassemble=HAL_FLASH_Unlock build/STM32F1.elf
```

```output
080003d8 <HAL_FLASH_Unlock>:
 80003d8:	4b06      	ldr	r3, [pc, #24]	@ (80003f4 <HAL_FLASH_Unlock+0x1c>)
 80003da:	6918      	ldr	r0, [r3, #16]
 80003dc:	f010 0080 	ands.w	r0, r0, #128	@ 0x80
 80003e0:	d006      	beq.n	80003f0 <HAL_FLASH_Unlock+0x18>
 80003e2:	4905      	ldr	r1, [pc, #20]	@ (80003f8 <HAL_FLASH_Unlock+0x20>)
 80003e4:	4a05      	ldr	r2, [pc, #20]	@ (80003fc <HAL_FLASH_Unlock+0x24>)
 80003e6:	6059      	str	r1, [r3, #4]
 80003e8:	605a      	str	r2, [r3, #4]
 80003ea:	6918      	ldr	r0, [r3, #16]
 80003ec:	f3c0 10c0 	ubfx	r0, r0, #7, #1
 80003f0:	4770      	bx	lr
 80003f2:	bf00      	nop
 80003f4:	40022000 	.word	0x40022000
 80003f8:	45670123 	.word	0x45670123
 80003fc:	cdef89ab 	.word	0xcdef89ab
```

咱们逐行读给您听。r3 装的是 Flash 寄存器区的基址 0x40022000，头一条 `ldr r0, [r3, #16]` 读的是偏移 0x10 处的 FLASH_CR，`ands #128` 留下的正是 bit 7，而 LOCK 位说的就是它。锁着的时候才往下走，`str r1, [r3, #4]` 和 `str r2, [r3, #4]` 把两把钥匙依次写进偏移 0x04 的 FLASH_KEYR，写完了回头再读一次 LOCK，`ubfx` 把 bit 7 抽了出来，拿它当了返回值来查，钥匙被收下的话，LOCK 就归了 0。锁位要是还在原来的地方，函数就报着错回来了，跟手册写的次序一个字不差。

## 擦一页要走的六步

PM0075 给页擦除开的方子有六步，咱们按顺序过一遍：头一步查 BSY，确认它现在是闲着的。第二步置 FLASH_CR 的 PER 位，表示咱们选的是页擦除。第三步往 FLASH_AR 写要擦的页里的随便哪个地址。第四步置好 STRT 的位，操作就启动起来了。第五步等的是 BSY 清回 0。第六步把这一页的内容读一遍，核对读回来的是不是全 0xFF<RefLink id="3" />。咱们把 HAL 的擦页函数反汇编出来对过，它干的就是中间三步：

```bash
arm-none-eabi-objdump -d --disassemble=HAL_FLASHEx_Erase build/STM32F1.elf | sed -n '/8000572:/,/8000596:/p'
```

```output
 8000572:	61f7      	str	r7, [r6, #28]
 8000574:	6923      	ldr	r3, [r4, #16]
 8000576:	f24c 3050 	movw	r0, #50000	@ 0xc350
 800057a:	f043 0302 	orr.w	r3, r3, #2
 800057e:	6123      	str	r3, [r4, #16]
 8000580:	6165      	str	r5, [r4, #20]
 8000582:	6923      	ldr	r3, [r4, #16]
 8000584:	f043 0340 	orr.w	r3, r3, #64	@ 0x40
 8000588:	6123      	str	r3, [r4, #16]
 800058a:	f7ff ff43 	bl	8000414 <FLASH_WaitForLastOperation>
 800058e:	6923      	ldr	r3, [r4, #16]
 8000590:	f023 0302 	bic.w	r3, r3, #2
 8000594:	6123      	str	r3, [r4, #16]
```

r4 装的还是 0x40022000 这个基址。`orr #2` 把 FLASH_CR 的 bit 1 置了起来，它置的是 PER 位，选的是页擦除。`str r5, [r4, #20]` 往偏移 0x14 的 FLASH_AR 写页地址，`orr #64` 置了 bit 6 的 STRT，操作就启动了。后面的 `bl FLASH_WaitForLastOperation` 做的是等 BSY 的事，HAL 在里面轮询 FLASH_SR 的 bit 0，顺手把完成标志 EOP 清了、把出错标志收成了返回值。擦完了 `bic #2` 把 PER 摘了下来，免得下回一进 FLASH_CR 又是擦除的模式。您把这几行跟 PM0075 的六步对着数，一步不缺的。

等 BSY 的事有个勘误要交代。ST 给 STM32F103x8/B 出的勘误表（ES0965）里有一节专门说它：STRT 置起来之后，BSY 要过了一拍才升上去，您要是写完 CR 就立刻读 SR，读回来的 BSY 可能还是 0，程序就当擦完了<RefLink id="6" preview="ES0965 Rev 15, 2.2.11 节，Flash memory BSY bit delay versus STRT bit setting" />。手册开的方子是置完 STRT 至少隔一拍再读 BSY。HAL 的等法是进函数读一次、再轮询，时间的底线用 HAL_GetTick 兜着，它替咱们把这个顺序排好了，您自己裸写寄存器的时候就得记着这一拍。

## 写半个字与那道半字的限制

编程的方子比擦除短：查 BSY，置 FLASH_CR 的 PG 位，往目标地址执行一次半字写，等 BSY 清回了 0，再回读写进去的数<RefLink id="3" />。为什么是半字呢，PM0075 的原话是主存储块一次写 16 位，写的长度要不是半字，FPEC 就给您回报总线错误<RefLink id="3" />。写机构的内部是怎么落实半字这个宽度的，PM0075 没画电路给咱们看，这一点笔者只能说到手册撑得住的那一半：您给它一个字节的写、或者一个 32 位的字写，它都接不住这样的写，总线上直接给您报错。所以 HAL 给的编程函数虽然收一个 64 位的数据参数，您要写一个字的时候，它内部也是分成了两个半字各写一遍，咱们反汇编核过，HAL_FLASH_Program 里管写的关键指令是 `strh`，写的一次只有半个字：

```bash
arm-none-eabi-objdump -d --disassemble=HAL_FLASH_Program build/STM32F1.elf | sed -n '/80004d2:/,/8000506:/p'
```

```output
 80004d2:	f8db 3010 	ldr.w	r3, [fp, #16]
 80004d6:	fa24 f202 	lsr.w	r2, r4, r2
 80004da:	ea40 0c02 	orr.w	ip, r0, r2
 80004de:	f043 0301 	orr.w	r3, r3, #1
 80004e2:	f8cb 3010 	str.w	r3, [fp, #16]
 80004e6:	f24c 3050 	movw	r0, #50000	@ 0xc350
 80004ea:	f8aa c000 	strh.w	ip, [sl]
 80004ee:	f7ff ff91 	bl	8000414 <FLASH_WaitForLastOperation>
 80004f2:	f8db 3010 	ldr.w	r3, [fp, #16]
 80004f6:	f10a 0a02 	add.w	sl, sl, #2
 80004fa:	f023 0301 	bic.w	r3, r3, #1
 80004fe:	f109 0910 	add.w	r9, r9, #16
 8000502:	f8cb 3010 	str.w	r3, [fp, #16]
 8000506:	b908      	cbnz	r0, 800050c <HAL_FLASH_Program+0x8c>
```

fp 装的是 0x40022000 这个基址。`orr #1` 把 FLASH_CR 的 bit 0 置了起来，它置的是 PG 位，选的是编程。`strh.w ip, [sl]` 是真正的写，sl 里装的是目标地址，写的是半字寄存器，紧跟了一轮等待。等完之后 `bic #1` 把 PG 摘掉了，地址 `add #2` 走到了下一个半字，循环把 64 位参数剩下的部分接着写完。一轮写要花的时间，咱们拿数据手册 Table 28 的数来算：典型 52.5 微秒、最快 40、最慢 70。这个工夫您自己掂量，咱们前面把系统时钟配到了 64 MHz（[配 PLL 和系统时钟的那一页](../../05-boot-and-clock/02-clock-tree/02-pll-and-sysclk)干的就是这件事），64 MHz 下一趟写够跑三千条上下的指令了，这就是为什么写 Flash 期间别指望 CPU 干别的，下面一节就把总线为什么停住说清楚。

## 写的时候取指怎么样

这颗芯片的程序就跑在您要写的那块 Flash 里，所以擦写进行时取指的去向是个躲不开的问题。PM0075 写得很直白：对 Flash 的写操作进行期间，任何对 Flash 的读都会把总线停住，读要一直等到写完了才继续，也就是说擦写进行时取指令和数据都取不了<RefLink id="2" preview="PM0075 Rev 2, 1.2 节，Overview 的总线停住说明" />。同一节还有一句反过来安慰人的话，只要 CPU 不去碰 Flash 的门，正在进行的擦写操作不挡 CPU，可惜咱们这颗芯片没有别的可执行存储，咱们的代码就躺在 Flash 里，所以这句安慰对咱们落不了地。

落下的后果您得掂量。擦掉一页要花 20 到 40 毫秒的时间，这期间内核取每一条指令都得等总线的放行，CPU 实际上是冻住了的。这时候要是来了中断，向量表的位置也在 Flash 里，取向量的活同样得等，中断就被推迟到擦写结束了才响应。咱们刷手机刷一半、程序冻 40 毫秒没什么感觉，可是您的程序里要是有个毫秒级的节拍器在走，SysTick（内核自带的毫秒节拍定时器，[中断那一章](../../04-exceptions/01-exception-model/06-handler-in-c)咱们已经跟它打过交道）的节拍就丢拍了。绕开的路子有两条，一是把擦写那段的代码复制到 SRAM 里去执行，二是干脆把长擦除安排在系统空闲、节拍不要紧的时刻，这个选择的分量，您做参数存储的时候自己掂量。还有一条要记下的是，PM0075 写明擦写进行期间片内的 HSI 振荡器必须开着，擦写的时钟由它供着，您要是把时钟切走了再动手，擦写就不干活了。

这部分在电脑上验不了，总线停住是芯片内部的时序行为，仿真器、调试器都替您把取指等好了。咱们留一个槽位，留给真正的开发板：

::: details 实验记录（待补）
验证层：真正的开发板（咱们手里的 Blue Pill，咱们的程序从 Flash 跑着，配合一个 GPIO 翻转的节拍信号）。
要观察什么：咱们往最后一页 0x0800FC00 发起一次页擦除，同时让另一个定时器中断按 1 kHz 的节奏翻 PC13，咱们拿示波器看中断的节拍在擦除期间断不断。
预期现象：擦除的那 20 到 40 毫秒里，示波器上的方波会断流，断流过后又接着跳了，断流的时长落进数据手册给的擦除时间区间，这样咱们就亲眼见到了总线被停住的样子。
手册依据：总线停住的行为写在 PM0075 的 1.2 节里。页擦除的时间在 DS5319 的 Table 28，给了 20 到 40 毫秒。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 咱们把整个流程走一遍

把上面几节的内容合起来，程序运行时写一个字进 Flash 的完整顺序是这样：HAL_FLASH_Unlock 写两把钥匙开锁，HAL_FLASHEx_Erase 做的是置 PER、写 AR、置 STRT、等 BSY，HAL_FLASH_Program 做的是置 PG、strh 写半字、等 BSY，最后由 HAL_FLASH_Lock 把 LOCK 写回了 1。咱们的小程序就是这么写的，目标挑了最后一页 0x0800FC00，擦掉了一页，再往里写进了 0x5AFEC0DE 这个字。哪一步要是出了岔子，FLASH_SR 里备着三面旗子给您报信，PGERR 报的是目标没擦干净，WRPRTERR 报的是地址落进了写保护的页，EOP 报的是一次操作圆满结束了，HAL 把它们收成了返回码，您读 HAL_FLASH_GetError 能拿到出错的细节。写保护本身是选项字节管的事，它是独立于这一套擦写寄存器的另一条锁，本章没有展开它的页，咱们这一页的擦写流程不经过它。

还有一桩勘误给您垫在后面，也是 ES0965 里的：Flash 的预取开着、等待是两档的情况下，睡眠模式里要是把 Flash 接口的时钟停了，短睡眠醒来后的取指可能出错<RefLink id="6" preview="ES0965 Rev 15, 2.2.1 节，Flash memory read after WFI/WFE instruction" />。手册开的方子是别停 Flash 接口的时钟，RCC 里 AHB 时钟使能寄存器的 FLITFEN 位保持复位值就行。咱们要玩低功耗、动到 Sleep 的时候，这件事得记在您的心上。

下一页咱们拿这一页的机制搭一个真东西，一块放在最后一页的参数记录，重点在掉电那一刻前后数据怎么保得住，[参数块的掉电可恢复](./02-parameter-record)正面回答它。[备份寄存器与 RTC](./03-backup-registers-and-rtc) 的故事在本章收尾，那边是不占 Flash 的另一条存数的路。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="up to 16 Kb × 64 bits divided into 128 pages of 1 Kbyte each for medium-density devices"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx embedded Flash memory programming manual"
    publisher="ST"
    year="2011"
    chapter="1.2, 2.3"
    quotes="During a write operation to the Flash memory, any attempt to read the Flash memory will stall the bus. || An ongoing Flash memory operation will not block the CPU as long as the CPU does not access the Flash memory."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx embedded Flash memory programming manual"
    publisher="ST"
    year="2011"
    chapter="2.3.3, 2.3.4"
    quotes="The main Flash memory can be programmed 16 bits at a time. Any attempt to write data that are not half-word long will result in a bus error response from the FPEC. || FPEC preliminarily reads the value at the addressed main Flash memory location and checks that it has been erased."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="STM32F103x8, STM32F103xB datasheet (DS5319)"
    publisher="ST"
    year="2019"
    chapter="Table 28, Table 29"
    quotes="tprog 16-bit programming time 40 to 70 µs || tERASE Page (1 KB) erase time 20 to 40 ms || NEND endurance 10 kcycles"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx embedded Flash memory programming manual"
    publisher="ST"
    year="2011"
    chapter="2.3.1, 2.3.2"
    quotes="KEY1 = 0x45670123, KEY2 = 0xCDEF89AB || Any wrong sequence locks up the FPEC block and FLASH_CR register until the next reset."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="ES0965: STM32F103x8/B medium-density device errata sheet"
    publisher="ST"
    year="2021"
    chapter="2.2.1, 2.2.11"
    quotes="Read the BSY bit at least one cycle after setting the STRT bit. || the FLITFEN bit in the RCC_AHBENR register must be set (keep the reset value)"
  />
</ReferenceCard>
