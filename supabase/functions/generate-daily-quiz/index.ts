import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

interface QuizTemplate {
    title: string;
    description: string;
    category: string;
    grade_level: number;
    difficulty: 'seedling' | 'leaf' | 'tree' | 'king';
    questions: Question[];
}

interface Question {
    question_type: 'multiple' | 'ox';
    question_text: string;
    correct_answer: string;
    options: string[];
    hint: string;
}

type QuizDifficulty = 'seedling' | 'leaf' | 'tree' | 'king';

interface DailyQuizBlueprint {
    category: string;
    difficulty: QuizDifficulty;
    topic: string;
    focusAreas?: string[];
    questionMixes?: string[][];
    avoidPatterns?: string[];
}

interface DailyQuizSpec extends DailyQuizBlueprint {
    gradeLevel: number;
    focus: string;
    questionMix: string[];
    avoidPatterns: string[];
    questionCount: number;
}

interface GeminiResponse {
    candidates?: Array<{
        content?: {
            parts?: Array<{ text?: string }>;
        };
    }>;
}

interface GeneratedQuiz {
    title?: string;
    description?: string;
    questions?: Partial<Question>[];
}

const categoryDescriptions: Record<string, string> = {
    korean: '국어/한글',
    math: '수학/계산',
    social: '사회/역사',
    science: '과학/자연',
    english: '영어',
    general: '일반 상식',
    art: '예술/체육',
    fun: '재미/오락',
};

const difficultyDescriptions: Record<QuizDifficulty, string> = {
    seedling: '1~2학년 수준의 매우 쉬운',
    leaf: '3~4학년 수준의 적당한',
    tree: '5~6학년 수준의 어려운',
    king: '최고 난이도의 도전적인',
};

const difficultyPriority: Record<QuizDifficulty, number> = {
    king: 4,
    tree: 3,
    leaf: 2,
    seedling: 1,
};

const GEMINI_MAX_ATTEMPTS = 3;
const GEMINI_RETRY_BASE_DELAY_MS = 1000;
const GEMINI_REQUEST_TIMEOUT_MS = 30000;
const GEMINI_GENERATION_CONCURRENCY = 3;

class GeminiApiError extends Error {
    status?: number;
    retryable: boolean;

    constructor(message: string, options: { status?: number; retryable?: boolean } = {}) {
        super(message);
        this.name = 'GeminiApiError';
        this.status = options.status;
        this.retryable = options.retryable ?? false;
    }
}

const categoryFocusAreas: Record<string, string[]> = {
    korean: [
        '짧은 글에서 핵심 단서 찾기',
        '등장인물의 마음과 까닭 연결하기',
        '문장 순서와 표현 의도 파악하기',
        '낱말 뜻을 문맥 안에서 이해하기',
    ],
    math: [
        '생활 장면 속 계산 전략 고르기',
        '그림과 표를 보고 식 세우기',
        '오답을 검산으로 찾아 고치기',
        '규칙을 발견해 다음 값을 예측하기',
    ],
    social: [
        '지도, 사진, 짧은 자료에서 정보 찾기',
        '역사 사건의 원인과 결과 연결하기',
        '지역과 세계의 생활 모습 비교하기',
        '시민 참여 상황에서 알맞은 판단하기',
    ],
    science: [
        '관찰 결과에서 공통점과 차이점 찾기',
        '실험 조건과 결과를 연결하기',
        '자연 현상을 생활 사례로 설명하기',
        '자료를 보고 과학 개념 추론하기',
    ],
    english: [
        '교실 물건 이름과 위치 표현',
        '가족, 동물, 좋아하는 것 말하기',
        '장소와 길 안내 표현 이해',
        '하루 일과와 빈도 표현',
        '짧은 대화에서 알맞은 응답 고르기',
        '짧은 영어 글의 핵심 내용 찾기',
    ],
    general: [
        '생활 속 안전 판단하기',
        '시간표와 달력을 보고 계획 세우기',
        '자료를 보고 근거 있는 선택하기',
        '상황에 맞는 예절과 규칙 고르기',
    ],
    art: [
        '색, 모양, 리듬의 표현 효과 찾기',
        '작품 감상에서 느낌과 근거 연결하기',
        '몸동작과 소리로 표현 방식 비교하기',
        '생활 속 디자인 의도 파악하기',
    ],
    fun: [
        '수수께끼 속 조건 정리하기',
        '패턴과 규칙을 찾아 추론하기',
        '상황 카드에서 가장 알맞은 선택 찾기',
        '놀이 규칙을 읽고 결과 예측하기',
    ],
};

const categoryQuestionMixes: Record<string, string[][]> = {
    korean: [
        ['낱말 뜻 이해', '문장 순서 배열', '인물 마음 추론', '중심 내용 찾기', 'OX 판단'],
        ['짧은 글 읽기', '까닭 찾기', '표현 의도 고르기', '문맥 단서 찾기', '적절한 제목 고르기'],
    ],
    math: [
        ['기초 계산', '문장제', '그림/표 해석', '검산', '규칙 찾기'],
        ['개념 확인', '생활 적용', '오답 고르기', '단계별 추론', 'OX 판단'],
    ],
    social: [
        ['자료 읽기', '비교하기', '원인과 결과', '상황 판단', 'OX 판단'],
        ['지도/표 해석', '용어 이해', '사례 연결', '역할 고르기', '근거 찾기'],
    ],
    science: [
        ['관찰 결과 해석', '개념 확인', '실험 조건 판단', '생활 사례 적용', 'OX 판단'],
        ['분류하기', '원인 추론', '자료 해석', '안전한 실험 방법', '알맞은 설명 고르기'],
    ],
    english: [
        ['단어 의미 연결', '짧은 대화 응답', '상황에 맞는 표현', '문장 뜻 이해', 'OX 판단'],
        [
            '듣기 상황 가정',
            '표지판/메모 읽기',
            '어순 감각',
            '질문과 대답 연결',
            '짧은 글 핵심 찾기',
        ],
    ],
    general: [
        ['상황 판단', '자료 읽기', '규칙 적용', '생활 문제 해결', 'OX 판단'],
        ['순서 정하기', '원인 찾기', '알맞은 선택', '근거 비교', '짧은 사례 이해'],
    ],
    art: [
        ['색과 모양 이해', '작품 감상', '표현 의도 찾기', '생활 속 예술', 'OX 판단'],
        ['리듬/동작 비교', '재료와 기법', '느낌과 근거 연결', '상황 표현 고르기', '감상 태도'],
    ],
    fun: [
        ['수수께끼', '패턴 찾기', '조건 추론', '규칙 적용', 'OX 판단'],
        ['짧은 이야기 퍼즐', '선택지 비교', '논리 단서 찾기', '다음 상황 예측', '생활 놀이 이해'],
    ],
};

const categoryAvoidPatterns: Record<string, string[]> = {
    english: [
        '인사말 뜻만 반복해서 묻기',
        '색깔 단어만 반복해서 묻기',
        'Hello/Good morning/Red/Blue 중심의 단순 문제 반복',
    ],
    math: ['숫자만 바꾼 단순 계산 5문제', '같은 연산 유형만 반복'],
    korean: ['낱말 뜻만 묻는 문제 반복', '본문 없는 중심 내용 문제'],
    science: ['용어 뜻만 암기식으로 묻기', '관찰/실험 상황 없는 단순 정의 문제'],
    social: ['연도나 이름만 암기식으로 묻기', '자료 없는 단순 지식 문제'],
    general: ['상식 OX만 반복', '너무 뻔한 예절 문제 반복'],
    art: ['색 이름만 묻는 문제 반복', '감상 근거 없는 느낌 문제'],
    fun: ['정답이 말장난에만 의존하는 문제', '같은 패턴 퍼즐 반복'],
};

const dailyQuizBlueprints: Record<number, DailyQuizBlueprint[]> = {
    1: [
        { category: 'korean', difficulty: 'seedling', topic: '받침 있는 낱말 읽기' },
        { category: 'math', difficulty: 'seedling', topic: '10 이하의 덧셈과 뺄셈' },
        { category: 'math', difficulty: 'leaf', topic: '그림으로 이해하는 덧셈과 뺄셈 문장제' },
        { category: 'science', difficulty: 'seedling', topic: '동물과 식물의 특징' },
        { category: 'general', difficulty: 'seedling', topic: '학교생활 안전과 예절' },
        { category: 'korean', difficulty: 'leaf', topic: '짧은 이야기의 순서와 인물 마음' },
        { category: 'science', difficulty: 'leaf', topic: '우리 주변 물건의 재료와 쓰임' },
        { category: 'fun', difficulty: 'seedling', topic: '생활 속 관찰력과 규칙 찾기' },
        { category: 'english', difficulty: 'seedling', topic: '교실 물건과 쉬운 영어 낱말' },
        { category: 'art', difficulty: 'seedling', topic: '색과 모양으로 보는 미술 놀이' },
    ],
    2: [
        { category: 'math', difficulty: 'seedling', topic: '두 자리 수 계산과 시각 읽기' },
        { category: 'math', difficulty: 'leaf', topic: '받아올림과 받아내림이 있는 계산' },
        { category: 'korean', difficulty: 'seedling', topic: '문장 부호와 짧은 글 이해' },
        { category: 'science', difficulty: 'seedling', topic: '계절과 날씨 변화' },
        { category: 'english', difficulty: 'seedling', topic: '기초 영어 인사와 색깔 단어' },
        { category: 'english', difficulty: 'leaf', topic: '가족, 동물, 좋아하는 것 말하기' },
        { category: 'general', difficulty: 'leaf', topic: '달력, 시간, 생활 계획 세우기' },
        { category: 'science', difficulty: 'leaf', topic: '물의 상태와 생활 속 변화' },
        { category: 'korean', difficulty: 'leaf', topic: '원인과 결과가 드러난 문장 읽기' },
        { category: 'art', difficulty: 'seedling', topic: '리듬과 몸동작으로 표현하기' },
    ],
    3: [
        { category: 'math', difficulty: 'seedling', topic: '곱셈구구와 간단한 나눗셈' },
        { category: 'social', difficulty: 'leaf', topic: '우리 고장과 지도 읽기' },
        { category: 'math', difficulty: 'leaf', topic: '곱셈과 나눗셈 기초' },
        { category: 'math', difficulty: 'tree', topic: '나눗셈 문장제와 검산' },
        { category: 'science', difficulty: 'leaf', topic: '물질의 상태와 변화' },
        { category: 'korean', difficulty: 'leaf', topic: '중심 문장 찾기' },
        { category: 'english', difficulty: 'seedling', topic: '알파벳 소리와 쉬운 단어' },
        { category: 'english', difficulty: 'leaf', topic: '장소와 위치를 묻고 답하기' },
        { category: 'social', difficulty: 'tree', topic: '고장의 문제 해결과 참여' },
        { category: 'general', difficulty: 'tree', topic: '정보 찾기와 생활 속 판단' },
    ],
    4: [
        { category: 'math', difficulty: 'seedling', topic: '큰 수와 어림하기' },
        { category: 'science', difficulty: 'leaf', topic: '식물의 한살이와 생태' },
        { category: 'math', difficulty: 'leaf', topic: '분수와 소수 기초' },
        { category: 'math', difficulty: 'tree', topic: '각도, 삼각형, 사각형의 성질' },
        { category: 'social', difficulty: 'leaf', topic: '지역의 생활 모습과 문화유산' },
        { category: 'english', difficulty: 'leaf', topic: '일상생활 영어 표현' },
        { category: 'science', difficulty: 'tree', topic: '화산과 지진, 지층과 화석' },
        { category: 'korean', difficulty: 'seedling', topic: '글쓴이의 생각과 까닭 찾기' },
        { category: 'english', difficulty: 'tree', topic: '하루 일과와 빈도 표현' },
        { category: 'fun', difficulty: 'leaf', topic: '수수께끼와 논리 퍼즐' },
    ],
    5: [
        { category: 'math', difficulty: 'leaf', topic: '약수와 배수의 기본 개념' },
        { category: 'science', difficulty: 'tree', topic: '태양계와 지구의 운동' },
        { category: 'math', difficulty: 'tree', topic: '약수와 배수, 분수 계산' },
        { category: 'math', difficulty: 'king', topic: '분수와 소수의 혼합 계산 응용' },
        { category: 'social', difficulty: 'tree', topic: '한국사 주요 사건과 인물' },
        { category: 'korean', difficulty: 'tree', topic: '글의 주장과 근거 파악' },
        { category: 'english', difficulty: 'leaf', topic: '비교 표현과 짧은 대화 이해' },
        { category: 'science', difficulty: 'leaf', topic: '생물의 구조와 기능 기초' },
        { category: 'english', difficulty: 'tree', topic: '길 안내와 이유 설명하기' },
        { category: 'art', difficulty: 'tree', topic: '작품 감상과 표현 의도 추론' },
    ],
    6: [
        { category: 'math', difficulty: 'leaf', topic: '비와 비율의 기본 의미' },
        { category: 'math', difficulty: 'tree', topic: '비와 비율, 백분율' },
        { category: 'math', difficulty: 'king', topic: '속력, 비례식, 백분율 응용' },
        { category: 'english', difficulty: 'tree', topic: '과거형과 미래 표현' },
        { category: 'english', difficulty: 'king', topic: '조건에 맞는 짧은 영어 글 이해' },
        { category: 'science', difficulty: 'tree', topic: '전기 회로와 에너지' },
        { category: 'social', difficulty: 'tree', topic: '민주주의와 세계 여러 나라' },
        { category: 'korean', difficulty: 'leaf', topic: '문학 작품의 표현과 분위기' },
        { category: 'science', difficulty: 'king', topic: '기체, 연소, 에너지 전환 심화' },
        { category: 'social', difficulty: 'leaf', topic: '세계 지리와 문화 비교' },
        { category: 'general', difficulty: 'king', topic: '자료 해석과 근거 있는 의사결정' },
    ],
};

const quizTemplates: QuizTemplate[] = [
    // ====== 4학년용 수학 seedling 1: 기초 연산 ======
    {
        title: '🌱 4학년 수학 기초 연산',
        description: '4학년을 위한 덧셈, 뺄셈, 곱셈 기초 연산 문제예요.',
        category: 'math',
        grade_level: 4,
        difficulty: 'seedling',
        questions: [
            {
                question_type: 'multiple',
                question_text: '125 + 37 = ?',
                correct_answer: '162',
                options: ['142', '152', '162', '172'],
                hint: '일의 자리부터 차근차근 더해보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '300 - 145 = ?',
                correct_answer: '155',
                options: ['145', '150', '155', '165'],
                hint: '먼저 300 - 100, 그다음 45를 빼보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '6 × 7 = ?',
                correct_answer: '42',
                options: ['36', '40', '42', '48'],
                hint: '6단 구구단을 떠올려 보세요.',
            },
            {
                question_type: 'ox',
                question_text: '5 × 8은 45이다. O일까요 X일까요?',
                correct_answer: 'X',
                options: ['O', 'X'],
                hint: '5 × 8은 5를 8번 더한 값이에요.',
            },
            {
                question_type: 'multiple',
                question_text: '다음 중 값이 가장 큰 것은?',
                correct_answer: '9 × 5',
                options: ['7 × 6', '8 × 4', '9 × 5', '10 × 3'],
                hint: '각각의 곱셈 결과를 계산해 보세요.',
            },
        ],
    },

    // ====== 4학년용 수학 leaf 2: 도형 기초 ======
    {
        title: '🍃 4학년 수학 도형 기초',
        description: '삼각형, 사각형, 직각을 구분하는 연습을 해봐요.',
        category: 'math',
        grade_level: 4,
        difficulty: 'leaf',
        questions: [
            {
                question_type: 'ox',
                question_text: '정사각형은 네 변의 길이가 모두 같다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '정사각형은 네 변, 네 각이 모두 같은 도형이에요.',
            },
            {
                question_type: 'multiple',
                question_text: '다음 중 삼각형이 아닌 것은?',
                correct_answer: '네 변을 가진 도형',
                options: [
                    '세 변을 가진 도형',
                    '네 변을 가진 도형',
                    '세 각을 가진 도형',
                    '직각 하나를 가진 도형',
                ],
                hint: '삼각형은 변이 몇 개일까요?',
            },
            {
                question_type: 'multiple',
                question_text: '직각은 몇 도인가요?',
                correct_answer: '90도',
                options: ['45도', '60도', '90도', '180도'],
                hint: '모서리처럼 꺾인 각도예요.',
            },
            {
                question_type: 'multiple',
                question_text: '다음 중 직사각형의 특징으로 알맞은 것은?',
                correct_answer: '네 각이 모두 직각이다.',
                options: [
                    '네 변의 길이가 모두 같다.',
                    '네 각이 모두 직각이다.',
                    '세 변의 길이가 같다.',
                    '한 각만 직각이다.',
                ],
                hint: '정사각형은 직사각형의 한 종류예요.',
            },
            {
                question_type: 'ox',
                question_text: '원에는 꼭짓점이 없다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '꼭짓점은 직선들이 만나는 점이에요.',
            },
        ],
    },

    // ====== 4학년용 국어 seedling 3: 읽기 이해 ======
    {
        title: '📖 4학년 국어 읽기 이해',
        description: '짧은 글을 읽고 내용을 이해하는 연습을 해봐요.',
        category: 'korean',
        grade_level: 4,
        difficulty: 'seedling',
        questions: [
            {
                question_type: 'multiple',
                question_text: '민수는 학교가 끝나고 도서관에 갔다. 민수가 간 곳은 어디인가요?',
                correct_answer: '도서관',
                options: ['학교', '놀이터', '도서관', '집'],
                hint: '문장에서 장소를 잘 찾아보세요.',
            },
            {
                question_type: 'multiple',
                question_text:
                    '다음 글을 읽고, 친구를 도와준 사람은 누구인지 고르세요.\n\n"지수는 무거운 가방을 들고 힘들어했다. 그때 민지가 와서 가방을 들어 주었다."',
                correct_answer: '민지',
                options: ['지수', '민지', '선생님', '모르겠다'],
                hint: '누가 가방을 들어 주었나요?',
            },
            {
                question_type: 'ox',
                question_text:
                    '"봄에는 꽃이 피고, 여름에는 날씨가 덥다." 이 문장에서 봄에는 날씨가 춥다고 했다. O일까요 X일까요?',
                correct_answer: 'X',
                options: ['O', 'X'],
                hint: '봄에 대해 뭐라고 말했는지 다시 읽어보세요.',
            },
            {
                question_type: 'multiple',
                question_text:
                    '다음 글의 내용과 알맞은 제목을 고르세요.\n\n"오늘 우리 반은 소풍을 갔다. 친구들과 함께 도시락을 나누어 먹고, 공에서 놀았다."',
                correct_answer: '즐거운 소풍',
                options: ['학교 급식 시간', '즐거운 소풍', '운동회 이야기', '시험 준비'],
                hint: '글에서 반복해서 나오는 활동이 무엇인지 보세요.',
            },
            {
                question_type: 'multiple',
                question_text:
                    '"민수는 비가 와도 약속을 지키기 위해 우산을 쓰고 놀이터로 갔다." 민수의 행동에서 알 수 있는 점은?',
                correct_answer: '약속을 잘 지키는 사람이다.',
                options: [
                    '약속 시간을 자주 잊는다.',
                    '우산을 좋아한다.',
                    '약속을 잘 지키는 사람이다.',
                    '놀이터를 싫어한다.',
                ],
                hint: '비가 오는데도 왜 나갔는지 생각해보세요.',
            },
        ],
    },

    // ====== 4학년용 과학 seedling 4: 계절과 날씨 ======
    {
        title: '🔬 4학년 과학: 계절과 날씨',
        description: '계절에 따라 달라지는 날씨를 알아봐요.',
        category: 'science',
        grade_level: 4,
        difficulty: 'seedling',
        questions: [
            {
                question_type: 'multiple',
                question_text: '다음 중 봄에 볼 수 있는 모습으로 가장 알맞은 것은?',
                correct_answer: '꽃이 피고 날씨가 따뜻해진다.',
                options: [
                    '눈이 많이 내리고 매우 춥다.',
                    '꽃이 피고 날씨가 따뜻해진다.',
                    '낙엽이 지고 쌀쌀해진다.',
                    '매우 덥고 장마가 온다.',
                ],
                hint: '봄, 여름, 가을, 겨울의 특징을 떠올려 보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '여름에 자주 일어나는 날씨 현상은 무엇인가요?',
                correct_answer: '장마와 소나기',
                options: ['눈보라', '안개', '장마와 소나기', '낙엽비'],
                hint: '비가 많이 오는 계절을 떠올려 보세요.',
            },
            {
                question_type: 'ox',
                question_text: '가을에는 나무의 잎이 푸르게 변한다. O일까요 X일까요?',
                correct_answer: 'X',
                options: ['O', 'X'],
                hint: '가을의 단풍을 생각해 보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '다음 중 겨울의 특징으로 알맞은 것은?',
                correct_answer: '기온이 낮고 눈이 내리기도 한다.',
                options: [
                    '기온이 높고 땀이 난다.',
                    '꽃이 피고 새싹이 난다.',
                    '기온이 낮고 눈이 내리기도 한다.',
                    '낙엽이 피고 나무가 푸르러진다.',
                ],
                hint: '겨울에 입는 옷을 떠올려 보세요.',
            },
            {
                question_type: 'ox',
                question_text:
                    '하루 동안의 기온과 날씨의 변화를 살피는 것을 "기후"라고 한다. O일까요 X일까요?',
                correct_answer: 'X',
                options: ['O', 'X'],
                hint: '짧은 기간의 날씨는 "날씨", 오랜 기간의 평균은 "기후"예요.',
            },
        ],
    },

    // ====== 4학년용 생활 leaf 5: 생활 예절과 안전 ======
    {
        title: '✨ 4학년 생활 예절과 안전',
        description: '학교와 집에서 지켜야 할 예절과 안전 수칙을 알아봐요.',
        category: 'general',
        grade_level: 4,
        difficulty: 'leaf',
        questions: [
            {
                question_type: 'multiple',
                question_text: '친구와 다툰 뒤 가장 알맞은 행동은 무엇인가요?',
                correct_answer: '서로 이야기를 나누고 먼저 사과한다.',
                options: [
                    '끝까지 화를 낸다.',
                    '다른 친구에게 험담한다.',
                    '서로 이야기를 나누고 먼저 사과한다.',
                    '다시는 말을 하지 않는다.',
                ],
                hint: '좋은 친구 관계를 유지하려면 어떻게 해야 할까요?',
            },
            {
                question_type: 'ox',
                question_text:
                    '횡단보도를 건널 때 파란 불이 켜지면 바로 뛰어가야 한다. O일까요 X일까요?',
                correct_answer: 'X',
                options: ['O', 'X'],
                hint: '좌우를 살핀 뒤 천천히 걸어가야 해요.',
            },
            {
                question_type: 'multiple',
                question_text:
                    '온라인에서 모르는 사람이 주소를 알려 달라고 할 때 어떻게 해야 하나요?',
                correct_answer: '개인 정보를 알려주지 않고 어른께 이야기한다.',
                options: [
                    '친하니까 알려준다.',
                    '정확한 집 주소를 보낸다.',
                    '개인 정보를 알려주지 않고 어른께 이야기한다.',
                    '전화번호만 알려준다.',
                ],
                hint: '개인 정보는 절대 함부로 알려주면 안 돼요.',
            },
            {
                question_type: 'multiple',
                question_text: '교실에서 지켜야 할 예절로 가장 알맞은 것은?',
                correct_answer: '수업 시간에 떠들지 않고 집중한다.',
                options: [
                    '친구의 물건을 허락 없이 사용한다.',
                    '수업 시간에 떠들지 않고 집중한다.',
                    '쓰레기를 책상 속에 넣어 둔다.',
                    '복도에서 큰 소리로 뛰어다닌다.',
                ],
                hint: '모두가 함께 사용하는 공간에서의 예절을 생각해 보세요.',
            },
            {
                question_type: 'ox',
                question_text:
                    '엘리베이터 안에서는 장난을 치지 않고 조용히 타야 한다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '작은 공간에서는 안전이 특히 중요해요.',
            },
        ],
    },

    // ====== 1학년용 국어 seedling: 낱말과 문장 ======
    {
        title: '📚 1학년 국어 낱말과 문장',
        description: '1학년을 위한 쉬운 낱말, 문장, 받침 문제예요.',
        category: 'korean',
        grade_level: 1,
        difficulty: 'seedling',
        questions: [
            {
                question_type: 'multiple',
                question_text: '다음 중 동물을 나타내는 낱말은 무엇인가요?',
                correct_answer: '강아지',
                options: ['연필', '강아지', '책상', '가방'],
                hint: '살아 움직이고 우리와 함께 지낼 수 있어요.',
            },
            {
                question_type: 'ox',
                question_text: '"학교"는 두 글자로 된 낱말이다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '학, 교를 한 글자씩 세어 보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '문장을 마칠 때 쓰는 기호는 무엇인가요?',
                correct_answer: '마침표',
                options: ['쉼표', '마침표', '물결표', '따옴표'],
                hint: '문장이 끝났다는 표시예요.',
            },
            {
                question_type: 'multiple',
                question_text: '"하늘이 파랗다."에서 색깔을 나타내는 말은?',
                correct_answer: '파랗다',
                options: ['하늘', '이', '파랗다', '없다'],
                hint: '어떤 색인지 알려 주는 말이에요.',
            },
            {
                question_type: 'ox',
                question_text: '"친구와 사이좋게 지내요."는 문장이다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '뜻이 이어져 있고 끝맺음이 있어요.',
            },
        ],
    },

    // ====== 2학년용 수학 seedling: 덧셈과 시각 ======
    {
        title: '🔢 2학년 수학 덧셈과 시각',
        description: '두 자리 수 계산과 시계를 읽는 연습을 해봐요.',
        category: 'math',
        grade_level: 2,
        difficulty: 'seedling',
        questions: [
            {
                question_type: 'multiple',
                question_text: '38 + 24 = ?',
                correct_answer: '62',
                options: ['52', '60', '62', '72'],
                hint: '일의 자리에서 받아올림이 있는지 확인해 보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '70 - 18 = ?',
                correct_answer: '52',
                options: ['48', '50', '52', '58'],
                hint: '70에서 20을 빼고 2를 다시 더해도 돼요.',
            },
            {
                question_type: 'ox',
                question_text: '1시간은 60분이다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '시계의 긴 바늘이 한 바퀴 도는 시간이에요.',
            },
            {
                question_type: 'multiple',
                question_text: '시계가 3시를 가리킬 때 짧은 바늘은 어디를 가리키나요?',
                correct_answer: '3',
                options: ['12', '3', '6', '9'],
                hint: '몇 시인지 알려 주는 바늘이에요.',
            },
            {
                question_type: 'multiple',
                question_text: '10이 5개이면 얼마인가요?',
                correct_answer: '50',
                options: ['15', '30', '50', '100'],
                hint: '10 + 10 + 10 + 10 + 10을 계산해 보세요.',
            },
        ],
    },

    // ====== 3학년용 사회 leaf: 우리 고장 ======
    {
        title: '🌍 3학년 사회 우리 고장',
        description: '지도, 방위, 공공장소 등 우리 고장을 알아봐요.',
        category: 'social',
        grade_level: 3,
        difficulty: 'leaf',
        questions: [
            {
                question_type: 'multiple',
                question_text: '지도에서 위쪽은 보통 어느 방향을 나타내나요?',
                correct_answer: '북쪽',
                options: ['동쪽', '서쪽', '남쪽', '북쪽'],
                hint: '나침반의 N이 가리키는 방향이에요.',
            },
            {
                question_type: 'ox',
                question_text: '도서관은 여러 사람이 함께 이용하는 공공장소이다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '공공장소에서는 모두를 위한 예절이 필요해요.',
            },
            {
                question_type: 'multiple',
                question_text: '고장의 옛 모습을 알 수 있는 자료로 알맞은 것은?',
                correct_answer: '옛 사진',
                options: ['새 장난감', '옛 사진', '오늘의 날씨', '급식 메뉴'],
                hint: '예전에 어떤 모습이었는지 보여 주는 자료예요.',
            },
            {
                question_type: 'multiple',
                question_text: '동서남북을 알아볼 때 사용하는 도구는?',
                correct_answer: '나침반',
                options: ['자', '나침반', '계산기', '돋보기'],
                hint: '방향을 알려 주는 도구예요.',
            },
            {
                question_type: 'ox',
                question_text: '고장마다 자연환경과 생활 모습이 다를 수 있다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '바닷가, 산, 도시의 생활 모습을 떠올려 보세요.',
            },
        ],
    },

    // ====== 5학년용 과학 tree: 생물과 환경 ======
    {
        title: '🌳 5학년 과학 생물과 환경',
        description: '생물의 특징과 환경의 관계를 이해하는 퀴즈예요.',
        category: 'science',
        grade_level: 5,
        difficulty: 'tree',
        questions: [
            {
                question_type: 'multiple',
                question_text: '식물이 스스로 양분을 만들 때 필요한 것은?',
                correct_answer: '햇빛',
                options: ['햇빛', '소금', '모래', '플라스틱'],
                hint: '광합성에 꼭 필요한 에너지예요.',
            },
            {
                question_type: 'ox',
                question_text: '생태계에는 생물 요소와 비생물 요소가 함께 있다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '물, 공기, 햇빛도 생태계에 영향을 줘요.',
            },
            {
                question_type: 'multiple',
                question_text: '먹이사슬에서 생산자에 해당하는 것은?',
                correct_answer: '풀',
                options: ['토끼', '여우', '풀', '독수리'],
                hint: '스스로 양분을 만드는 생물을 찾아보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '동물이 겨울을 나기 위해 잠을 자는 것을 무엇이라고 하나요?',
                correct_answer: '겨울잠',
                options: ['여름잠', '겨울잠', '낮잠', '선잠'],
                hint: '곰이나 개구리를 떠올려 보세요.',
            },
            {
                question_type: 'ox',
                question_text: '환경이 변하면 생물의 생활 모습도 달라질 수 있다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '먹이와 살 곳이 바뀌면 생물도 영향을 받아요.',
            },
        ],
    },

    // ====== 6학년용 영어 tree: 기본 표현 ======
    {
        title: '🔤 6학년 영어 기본 표현',
        description: '초등 고학년을 위한 영어 단어와 생활 표현 퀴즈예요.',
        category: 'english',
        grade_level: 6,
        difficulty: 'tree',
        questions: [
            {
                question_type: 'multiple',
                question_text: '"나는 과학을 좋아해요."를 영어로 가장 알맞게 표현한 것은?',
                correct_answer: 'I like science.',
                options: ['I like science.', 'I am science.', 'I has science.', 'I go science.'],
                hint: '좋아한다는 표현은 like를 사용해요.',
            },
            {
                question_type: 'multiple',
                question_text: '"library"의 뜻은 무엇인가요?',
                correct_answer: '도서관',
                options: ['운동장', '도서관', '병원', '시장'],
                hint: '책을 읽거나 빌리는 곳이에요.',
            },
            {
                question_type: 'ox',
                question_text: '"What time is it?"은 시간을 묻는 표현이다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: 'time이라는 단어에 주목해 보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '다음 중 과거를 나타내는 표현은?',
                correct_answer: 'yesterday',
                options: ['today', 'tomorrow', 'yesterday', 'now'],
                hint: '어제를 뜻하는 단어예요.',
            },
            {
                question_type: 'multiple',
                question_text: '"Can I help you?"의 자연스러운 뜻은?',
                correct_answer: '도와드릴까요?',
                options: ['몇 살인가요?', '도와드릴까요?', '어디 가나요?', '무엇을 먹나요?'],
                hint: '가게나 안내 데스크에서 들을 수 있어요.',
            },
        ],
    },

    // ====== 6학년용 수학 king: 비와 비례 ======
    {
        title: '👑 6학년 수학 비와 비례',
        description: '비, 비율, 백분율을 활용해 보는 도전 퀴즈예요.',
        category: 'math',
        grade_level: 6,
        difficulty: 'king',
        questions: [
            {
                question_type: 'multiple',
                question_text: '20의 25%는 얼마인가요?',
                correct_answer: '5',
                options: ['4', '5', '10', '25'],
                hint: '25%는 1/4과 같아요.',
            },
            {
                question_type: 'multiple',
                question_text: '3:5와 같은 비는 무엇인가요?',
                correct_answer: '6:10',
                options: ['3:10', '5:3', '6:10', '9:10'],
                hint: '두 수에 같은 수를 곱해 보세요.',
            },
            {
                question_type: 'ox',
                question_text: '0.5는 50%와 같다. O일까요 X일까요?',
                correct_answer: 'O',
                options: ['O', 'X'],
                hint: '소수에 100을 곱하면 백분율이 돼요.',
            },
            {
                question_type: 'multiple',
                question_text: '사과 4개가 2000원이라면 사과 1개 가격은?',
                correct_answer: '500원',
                options: ['400원', '500원', '600원', '800원'],
                hint: '전체 가격을 개수로 나누어 보세요.',
            },
            {
                question_type: 'multiple',
                question_text: '분수 2/5를 백분율로 나타내면?',
                correct_answer: '40%',
                options: ['20%', '25%', '40%', '50%'],
                hint: '2를 5로 나누면 0.4예요.',
            },
        ],
    },
];
const DAILY_AI_QUESTION_COUNT = 5;
const KOREA_TIME_ZONE = 'Asia/Seoul';
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-3.8-flash';

function getKoreanDateParts(date: Date): { year: number; month: number; day: number } {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: KOREA_TIME_ZONE,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
    }).formatToParts(date);

    const values = Object.fromEntries(
        parts
            .filter((part) => part.type !== 'literal')
            .map((part) => [part.type, Number(part.value)]),
    );

    return {
        year: values.year,
        month: values.month,
        day: values.day,
    };
}

function getDayOfYear(date: Date): number {
    const { year, month, day } = getKoreanDateParts(date);
    const startOfYear = Date.UTC(year, 0, 0);
    const currentDay = Date.UTC(year, month - 1, day);

    return Math.floor((currentDay - startOfYear) / 86400000);
}

function getKoreanHour(date: Date): number {
    const hour = new Intl.DateTimeFormat('en-US', {
        timeZone: KOREA_TIME_ZONE,
        hour: 'numeric',
        hourCycle: 'h23',
    }).format(date);

    return Number(hour);
}

function formatKoreanDate(date: Date): string {
    return new Intl.DateTimeFormat('ko-KR', { timeZone: KOREA_TIME_ZONE }).format(date);
}

function positiveModulo(value: number, divisor: number): number {
    return ((value % divisor) + divisor) % divisor;
}

function pickBlueprintForGrade(
    gradeLevel: number,
    seed: number,
    predicate: (blueprint: DailyQuizBlueprint) => boolean,
): DailyQuizBlueprint | undefined {
    const candidates = dailyQuizBlueprints[gradeLevel].filter(predicate);

    if (candidates.length === 0) {
        return undefined;
    }

    return candidates[positiveModulo(seed, candidates.length)];
}

function pickHardestBlueprintForGrade(
    gradeLevel: number,
    seed: number,
    predicate: (blueprint: DailyQuizBlueprint) => boolean,
): DailyQuizBlueprint | undefined {
    const candidates = dailyQuizBlueprints[gradeLevel].filter(predicate);

    if (candidates.length === 0) {
        return undefined;
    }

    const highestPriority = Math.max(
        ...candidates.map((blueprint) => difficultyPriority[blueprint.difficulty]),
    );
    const hardestCandidates = candidates.filter(
        (blueprint) => difficultyPriority[blueprint.difficulty] === highestPriority,
    );

    return hardestCandidates[positiveModulo(seed, hardestCandidates.length)];
}

function pickFromList<T>(items: T[] | undefined, seed: number): T | undefined {
    if (!items || items.length === 0) {
        return undefined;
    }

    return items[positiveModulo(seed, items.length)];
}

function buildDailyQuizSpec(
    blueprint: DailyQuizBlueprint,
    gradeLevel: number,
    seed: number,
): DailyQuizSpec {
    const focus =
        pickFromList(blueprint.focusAreas, seed) ||
        pickFromList(categoryFocusAreas[blueprint.category], seed + gradeLevel) ||
        blueprint.topic;
    const questionMix = pickFromList(blueprint.questionMixes, seed + 1) ||
        pickFromList(categoryQuestionMixes[blueprint.category], seed + gradeLevel + 1) || [
            '개념 확인',
            '상황 적용',
            '자료 해석',
            '추론',
            'OX 판단',
        ];
    const avoidPatterns = [
        ...(categoryAvoidPatterns[blueprint.category] || []),
        ...(blueprint.avoidPatterns || []),
    ];

    return {
        ...blueprint,
        gradeLevel,
        focus,
        questionMix,
        avoidPatterns,
        questionCount: DAILY_AI_QUESTION_COUNT,
    };
}

function applyBlueprintToSpec(
    specs: DailyQuizSpec[],
    index: number,
    blueprint: DailyQuizBlueprint | undefined,
    seed = 0,
): void {
    if (!blueprint) {
        return;
    }

    specs[index] = buildDailyQuizSpec(blueprint, specs[index].gradeLevel, seed);
}

function getCategoryCounts(specs: DailyQuizSpec[]): Map<string, number> {
    const counts = new Map<string, number>();

    for (const spec of specs) {
        counts.set(spec.category, (counts.get(spec.category) || 0) + 1);
    }

    return counts;
}

function rebalanceCategoryDiversity(specs: DailyQuizSpec[], hourlySeed: number) {
    const maxPerCategory = 2;
    const preferredCategories = [
        'korean',
        'math',
        'science',
        'social',
        'english',
        'general',
        'art',
        'fun',
    ];
    const counts = getCategoryCounts(specs);

    for (const [category, count] of counts.entries()) {
        if (count <= maxPerCategory) {
            continue;
        }

        const duplicateIndexes = specs
            .map((spec, index) => (spec.category === category ? index : -1))
            .filter((index) => index >= 0)
            .slice(maxPerCategory);

        for (const index of duplicateIndexes) {
            const targetCategory = preferredCategories.find(
                (candidate) =>
                    (getCategoryCounts(specs).get(candidate) || 0) < maxPerCategory &&
                    dailyQuizBlueprints[specs[index].gradeLevel].some(
                        (blueprint) => blueprint.category === candidate,
                    ),
            );

            if (!targetCategory) {
                continue;
            }

            applyBlueprintToSpec(
                specs,
                index,
                pickHardestBlueprintForGrade(
                    specs[index].gradeLevel,
                    hourlySeed + index,
                    (blueprint) => blueprint.category === targetCategory,
                ),
                hourlySeed + index,
            );
        }
    }
}

function enforceSingleKingDifficulty(specs: DailyQuizSpec[], hourlySeed: number) {
    let kingIndexes = specs
        .map((spec, index) => (spec.difficulty === 'king' ? index : -1))
        .filter((index) => index >= 0);

    if (kingIndexes.length === 0) {
        const kingCapableIndexes = specs
            .map((spec, index) =>
                dailyQuizBlueprints[spec.gradeLevel].some(
                    (blueprint) => blueprint.difficulty === 'king',
                )
                    ? index
                    : -1,
            )
            .filter((index) => index >= 0);

        if (kingCapableIndexes.length === 0) {
            return;
        }

        const replaceIndex =
            kingCapableIndexes[positiveModulo(hourlySeed, kingCapableIndexes.length)];

        applyBlueprintToSpec(
            specs,
            replaceIndex,
            pickBlueprintForGrade(
                specs[replaceIndex].gradeLevel,
                hourlySeed,
                (blueprint) => blueprint.difficulty === 'king',
            ),
            hourlySeed + replaceIndex,
        );
        kingIndexes = [replaceIndex];
    }

    if (kingIndexes.length <= 1) {
        return;
    }

    const keepKingIndex = kingIndexes[positiveModulo(hourlySeed, kingIndexes.length)];

    for (const index of kingIndexes) {
        if (index === keepKingIndex) {
            continue;
        }

        applyBlueprintToSpec(
            specs,
            index,
            pickHardestBlueprintForGrade(
                specs[index].gradeLevel,
                hourlySeed + index,
                (blueprint) => blueprint.difficulty !== 'king',
            ),
            hourlySeed + index,
        );
    }
}

function ensureEnglishCategory(specs: DailyQuizSpec[], hourlySeed: number) {
    if (specs.some((spec) => spec.category === 'english')) {
        return;
    }

    const englishCapableIndexes = specs
        .map((spec, index) =>
            dailyQuizBlueprints[spec.gradeLevel].some(
                (blueprint) => blueprint.category === 'english',
            )
                ? index
                : -1,
        )
        .filter((index) => index >= 0 && specs[index].difficulty !== 'king');

    if (englishCapableIndexes.length === 0) {
        return;
    }

    const replaceIndex =
        englishCapableIndexes[positiveModulo(hourlySeed, englishCapableIndexes.length)];
    const alreadyHasKing = specs.some((spec) => spec.difficulty === 'king');

    applyBlueprintToSpec(
        specs,
        replaceIndex,
        pickHardestBlueprintForGrade(
            specs[replaceIndex].gradeLevel,
            hourlySeed + replaceIndex,
            (blueprint) =>
                blueprint.category === 'english' &&
                (!alreadyHasKing || blueprint.difficulty !== 'king'),
        ),
        hourlySeed + replaceIndex,
    );
}

function sortSpecsByDifficultyPriority(specs: DailyQuizSpec[]): DailyQuizSpec[] {
    return [...specs].sort((a, b) => {
        const difficultyDelta = difficultyPriority[b.difficulty] - difficultyPriority[a.difficulty];

        if (difficultyDelta !== 0) {
            return difficultyDelta;
        }

        return b.gradeLevel - a.gradeLevel;
    });
}

function selectDailyAiSpecs(date: Date): DailyQuizSpec[] {
    const dayOfYear = getDayOfYear(date);
    const hour = getKoreanHour(date);
    const hourlySeed = dayOfYear * 24 + hour;

    const specs = [1, 2, 3, 4, 5, 6].map((gradeLevel, index) => {
        const blueprint =
            pickHardestBlueprintForGrade(
                gradeLevel,
                hourlySeed + gradeLevel * 2 + index,
                () => true,
            ) || dailyQuizBlueprints[gradeLevel][0];

        return buildDailyQuizSpec(blueprint, gradeLevel, hourlySeed + index);
    });

    rebalanceCategoryDiversity(specs, hourlySeed);
    enforceSingleKingDifficulty(specs, hourlySeed);
    ensureEnglishCategory(specs, hourlySeed);
    rebalanceCategoryDiversity(specs, hourlySeed);
    enforceSingleKingDifficulty(specs, hourlySeed);

    return sortSpecsByDifficultyPriority(specs);
}

function buildGeminiPrompt(spec: DailyQuizSpec, dateLabel: string, sequence: number): string {
    const categoryDesc = categoryDescriptions[spec.category] || spec.category;
    const difficultyDesc = difficultyDescriptions[spec.difficulty];
    const questionMix = spec.questionMix.map((item, index) => `${index + 1}. ${item}`).join('\n');
    const avoidPatterns = spec.avoidPatterns.map((item) => `- ${item}`).join('\n');

    return `당신은 한국 초등학생을 위한 교육용 퀴즈 생성 전문가입니다.
오늘 날짜는 ${dateLabel}이고, 매시간 새롭게 공개되는 자동 퀴즈 ${sequence}번을 만들고 있습니다.

아래 조건에 맞는 완전히 새로운 퀴즈를 JSON 형식으로만 생성해주세요.

- 대상 학년: 초등학교 ${spec.gradeLevel}학년
- 과목/카테고리: ${categoryDesc}
- 주제: ${spec.topic}
- 이번 회차 세부 소재: ${spec.focus}
- 난이도: ${difficultyDesc}
- 문제 수: ${spec.questionCount}개
- 문제 유형: 객관식(multiple)과 OX(ox)를 섞어서 사용

문제 구성 방식:
${questionMix}

피해야 할 반복 패턴:
${avoidPatterns || '- 같은 제목과 같은 소재를 숫자만 바꿔 반복하기'}

반드시 아래 JSON 형식만 반환하세요. 설명, 마크다운, 코드블록은 포함하지 마세요.
{
  "title": "퀴즈 제목 (이모지 1개 포함)",
  "description": "퀴즈에 대한 한 문장 설명",
  "questions": [
    {
      "question_type": "multiple",
      "question_text": "문제 내용",
      "correct_answer": "정답",
      "options": ["선택지1", "선택지2", "선택지3", "선택지4"],
      "hint": "정답을 직접 말하지 않는 짧은 힌트"
    }
  ]
}

중요 규칙:
1. question_type은 "multiple" 또는 "ox"만 사용합니다.
2. multiple은 options 4개를 제공하고 correct_answer가 options 중 하나와 정확히 일치해야 합니다.
3. ox는 options를 ["O", "X"]로 제공하고 correct_answer는 "O" 또는 "X"만 사용합니다.
4. 모든 문제는 한국 초등학교 ${spec.gradeLevel}학년 수준에 맞아야 합니다.
5. 문제와 선택지는 서로 중복되지 않게 하세요.
6. 정답이 모호하거나 논란이 있을 수 있는 문제는 만들지 마세요.
7. 제목은 "즐거운 OO 놀이", "신나는 OO 퀴즈", "반짝반짝 OO"처럼 흔한 표현을 반복하지 말고, 오늘의 세부 소재가 드러나게 구체적으로 만드세요.
8. 주제보다 세부 소재를 우선하여 문제 상황, 예시, 문장, 보기 구성을 다르게 만드세요.
9. 문제 구성 방식 5개를 각각 반영해서 같은 유형의 문제만 반복하지 마세요.
10. 영어 퀴즈라도 매번 인사/색깔만 반복하지 말고, 요청된 세부 소재와 문제 구성 방식에 맞춰 다르게 만드세요.
11. 매시간 자동 생성 묶음에는 영어 카테고리 퀴즈가 1개 이상, 킹왕짱(king) 난이도 퀴즈가 정확히 1개 포함되도록 서버가 스펙을 배정합니다.
12. 난이도 우선순위는 king > tree > leaf > seedling입니다. 이 요청의 대상 학년, 과목, 주제, 세부 소재, 난이도를 반드시 따르세요.`;
}

function parseGeneratedQuiz(content: string): GeneratedQuiz {
    let jsonContent = content.trim();

    if (jsonContent.startsWith('```json')) {
        jsonContent = jsonContent.slice(7);
    }
    if (jsonContent.startsWith('```')) {
        jsonContent = jsonContent.slice(3);
    }
    if (jsonContent.endsWith('```')) {
        jsonContent = jsonContent.slice(0, -3);
    }

    return JSON.parse(jsonContent.trim());
}

function truncateTitle(title: string): string {
    const normalizedTitle = title.trim();

    if (!normalizedTitle) {
        throw new Error('AI 응답 title이 비어 있습니다.');
    }

    if (normalizedTitle.length <= 100) {
        return normalizedTitle;
    }

    return normalizedTitle.slice(0, 99).trimEnd();
}

function normalizeGeneratedQuiz(generatedQuiz: GeneratedQuiz, spec: DailyQuizSpec): QuizTemplate {
    if (
        !generatedQuiz.title ||
        !generatedQuiz.questions ||
        !Array.isArray(generatedQuiz.questions)
    ) {
        throw new Error('AI 응답에 title 또는 questions가 없습니다.');
    }

    const questions = generatedQuiz.questions
        .slice(0, spec.questionCount)
        .map((question, index) => {
            const questionType = question.question_type === 'ox' ? 'ox' : 'multiple';
            const options = Array.isArray(question.options)
                ? question.options.map((option) => String(option).trim()).filter(Boolean)
                : [];
            const correctAnswer = String(question.correct_answer || '').trim();
            const questionText = String(question.question_text || '').trim();

            if (!questionText) {
                throw new Error(`AI 응답 ${index + 1}번 문제의 question_text가 비어 있습니다.`);
            }

            if (!correctAnswer) {
                throw new Error(`AI 응답 ${index + 1}번 문제의 correct_answer가 비어 있습니다.`);
            }

            if (questionType === 'ox') {
                if (correctAnswer !== 'O' && correctAnswer !== 'X') {
                    throw new Error(`AI 응답 ${index + 1}번 OX 문제의 정답이 O/X가 아닙니다.`);
                }

                return {
                    question_type: 'ox' as const,
                    question_text: questionText,
                    correct_answer: correctAnswer,
                    options: ['O', 'X'],
                    hint: String(question.hint || ''),
                };
            }

            if (options.length !== 4) {
                throw new Error(`AI 응답 ${index + 1}번 객관식 문제의 선택지가 4개가 아닙니다.`);
            }

            if (!options.includes(correctAnswer)) {
                throw new Error(`AI 응답 ${index + 1}번 객관식 문제의 정답이 선택지에 없습니다.`);
            }

            return {
                question_type: 'multiple' as const,
                question_text: questionText,
                correct_answer: correctAnswer,
                options,
                hint: String(question.hint || ''),
            };
        });

    if (questions.length < spec.questionCount) {
        throw new Error(`AI 응답 문제 수가 부족합니다. ${questions.length}/${spec.questionCount}`);
    }

    return {
        title: truncateTitle(String(generatedQuiz.title)),
        description: String(
            generatedQuiz.description || `${spec.gradeLevel}학년 ${spec.topic} 퀴즈`,
        ),
        category: spec.category,
        grade_level: spec.gradeLevel,
        difficulty: spec.difficulty,
        questions,
    };
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGeminiStatus(status: number): boolean {
    return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function maskSensitiveProviderText(text: string): string {
    return text
        .replace(/api_key:[A-Za-z0-9_-]+/g, 'api_key:[REDACTED]')
        .replace(/AIza[A-Za-z0-9_-]{20,}/g, '[REDACTED_API_KEY]')
        .replace(/([?&]key=)[^&\s"']+/g, '$1[REDACTED]');
}

async function generateQuizTemplateWithGemini(
    spec: DailyQuizSpec,
    dateLabel: string,
    sequence: number,
): Promise<QuizTemplate> {
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    if (!geminiApiKey) {
        throw new Error('GEMINI_API_KEY 환경 변수가 설정되지 않았습니다.');
    }

    let lastError: unknown;

    for (let attempt = 1; attempt <= GEMINI_MAX_ATTEMPTS; attempt++) {
        try {
            const response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${geminiApiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
                    body: JSON.stringify({
                        contents: [
                            {
                                role: 'user',
                                parts: [{ text: buildGeminiPrompt(spec, dateLabel, sequence) }],
                            },
                        ],
                        generationConfig: {
                            responseMimeType: 'application/json',
                            temperature: 0.9,
                        },
                    }),
                },
            );

            if (!response.ok) {
                const errorText = maskSensitiveProviderText(await response.text());
                const retryable = isRetryableGeminiStatus(response.status);
                throw new GeminiApiError(`Gemini API 호출 실패: ${response.status} ${errorText}`, {
                    status: response.status,
                    retryable,
                });
            }

            const data = (await response.json()) as GeminiResponse;
            const content = data.candidates?.[0]?.content?.parts
                ?.map((part) => part.text || '')
                .join('')
                .trim();

            if (!content) {
                throw new Error('Gemini API 응답 텍스트가 비어 있습니다.');
            }

            return normalizeGeneratedQuiz(parseGeneratedQuiz(content), spec);
        } catch (error) {
            lastError = error;
            const retryable =
                error instanceof GeminiApiError
                    ? error.retryable
                    : error instanceof TypeError ||
                      (error instanceof DOMException &&
                          (error.name === 'TimeoutError' || error.name === 'AbortError'));

            if (!retryable) {
                throw error;
            }

            if (attempt === GEMINI_MAX_ATTEMPTS) {
                throw error instanceof GeminiApiError
                    ? error
                    : new GeminiApiError(
                          `Gemini API 네트워크 오류: ${
                              error instanceof Error ? error.message : String(error)
                          }`,
                          { retryable: true },
                      );
            }

            await sleep(GEMINI_RETRY_BASE_DELAY_MS * attempt);
        }
    }

    throw lastError instanceof Error
        ? lastError
        : new Error('Gemini API 호출 중 알 수 없는 오류가 발생했습니다.');
}

// 모든 스펙의 퀴즈를 DB 저장 없이 먼저 생성한다. 하나라도 실패하면 즉시 예외를 던진다.
async function generateAllTemplates(
    specs: DailyQuizSpec[],
    dateLabel: string,
): Promise<QuizTemplate[]> {
    const templates: QuizTemplate[] = new Array(specs.length);
    let nextIndex = 0;
    let failure: { error: unknown } | undefined;

    const worker = async () => {
        while (!failure) {
            const index = nextIndex++;

            if (index >= specs.length) {
                return;
            }

            try {
                templates[index] = await generateQuizTemplateWithGemini(
                    specs[index],
                    dateLabel,
                    index + 1,
                );
            } catch (aiError) {
                console.error('AI 퀴즈 생성 실패:', {
                    spec: specs[index],
                    error: aiError instanceof Error ? aiError.message : aiError,
                });
                failure ??= { error: aiError };
                return;
            }
        }
    };

    await Promise.all(
        Array.from({ length: Math.min(GEMINI_GENERATION_CONCURRENCY, specs.length) }, worker),
    );

    if (failure) {
        throw failure.error;
    }

    return templates;
}

// 저장 도중 실패했을 때 이미 만든 퀴즈를 되돌린다.
async function deleteQuizzes(
    supabase: ReturnType<typeof createClient>,
    quizIds: string[],
): Promise<void> {
    if (quizIds.length === 0) {
        return;
    }

    for (const table of ['quiz_generation_history', 'quiz_questions']) {
        const { error } = await supabase.from(table).delete().in('quiz_id', quizIds);

        if (error) {
            console.error(`롤백 실패 (${table}):`, error);
        }
    }

    const { error } = await supabase.from('quizzes').delete().in('id', quizIds);

    if (error) {
        console.error('롤백 실패 (quizzes):', error);
    }
}

async function getAdminUserId(supabase: ReturnType<typeof createClient>): Promise<string> {
    const { data, error } = await supabase
        .from('profiles')
        .select('id')
        .eq('role', 'admin')
        .order('created_at', { ascending: true })
        .limit(1);

    if (error) {
        throw new Error(`관리자 사용자 조회 실패: ${error.message}`);
    }

    const adminUser = data?.[0];

    if (!adminUser?.id) {
        throw new Error(
            'admin role 사용자를 찾을 수 없습니다. profiles 테이블에서 role = admin 인 사용자를 1명 이상 설정하세요.',
        );
    }

    return adminUser.id;
}
// 단일 퀴즈 생성 함수
async function createQuizFromTemplate(
    supabase: ReturnType<typeof createClient>,
    template: QuizTemplate,
    systemUserId: string,
    dateLabel?: string,
): Promise<{ quiz_id: string; title: string; questions_count: number }> {
    const today = new Date();
    const generationLabel = dateLabel || formatKoreanDate(today);
    console.log(
        `퀴즈 생성 시작: ${template.title}, 사용자 ID: ${systemUserId}, 생성 라벨: ${generationLabel}`,
    );

    // 퀴즈 생성
    const { data: quiz, error: quizError } = await supabase
        .from('quizzes')
        .insert({
            created_by: systemUserId,
            title: template.title,
            description: template.description,
            category: template.category,
            grade_level: template.grade_level,
            difficulty: template.difficulty,
            is_public: true,
        })
        .select()
        .single();

    if (quizError) {
        console.error('퀴즈 INSERT 에러:', quizError);
        throw new Error(`퀴즈 생성 실패: ${quizError.message}`);
    }

    console.log(`퀴즈 생성 완료: ${quiz.id}`);

    // 질문들 생성
    const questions = template.questions.map((q, index) => ({
        quiz_id: quiz.id,
        question_type: q.question_type,
        question_text: q.question_text,
        correct_answer: q.correct_answer,
        options: q.options,
        hint: q.hint,
        order_index: index,
    }));

    const { error: questionsError } = await supabase.from('quiz_questions').insert(questions);

    if (questionsError) {
        console.error('질문 INSERT 에러:', questionsError);
        await deleteQuizzes(supabase, [quiz.id]);
        throw new Error(`질문 생성 실패: ${questionsError.message}`);
    }

    console.log(`질문 ${questions.length}개 생성 완료`);

    // 생성 이력 기록
    const { error: historyError } = await supabase.from('quiz_generation_history').insert({
        quiz_id: quiz.id,
        template_name: template.title,
        generated_at: new Date().toISOString(),
    });

    if (historyError) {
        console.error('히스토리 기록 실패:', historyError);
        // 히스토리 실패는 치명적이지 않으므로 계속 진행
    }

    return {
        quiz_id: quiz.id,
        title: quiz.title,
        questions_count: questions.length,
    };
}

/** 상수 시간 문자열 비교 (타이밍 공격 방지) */
function safeEqual(a: string, b: string): boolean {
    const enc = new TextEncoder();
    const x = enc.encode(a);
    const y = enc.encode(b);
    let diff = x.length ^ y.length;
    const len = Math.max(x.length, y.length);
    for (let i = 0; i < len; i++) {
        diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
    }
    return diff === 0;
}

/**
 * 실패 알림 (선택). ALERT_WEBHOOK_URL 이 설정된 경우 Slack incoming webhook 호환 JSON({ text })을 전송한다.
 * 알림 실패가 본 처리에 영향을 주지 않도록 모든 오류를 삼킨다.
 */
async function notifyFailure(mode: string, message: string): Promise<void> {
    const url = Deno.env.get('ALERT_WEBHOOK_URL');
    if (!url) return;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                text: `🚨 [GoGoQuizKing] 퀴즈 자동 생성 실패 (mode=${mode})\n${message.slice(0, 500)}`,
            }),
        });
    } catch (e) {
        console.error('실패 알림 전송 오류:', e instanceof Error ? e.message : e);
    }
}

/**
 * 퀴즈 생성 Edge Function
 *
 * 요청 방식:
 * 1. mode: 'daily' (기본값) - 오늘 날짜 기준으로 학년별 퀴즈를 다양하게 생성
 * 2. mode: 'all' - 모든 템플릿으로 퀴즈 한 번에 생성
 * 3. mode: 'single' + index - 특정 인덱스의 템플릿으로 퀴즈 생성
 * 4. mode: 'batch' + count - 지정한 개수만큼 순차적으로 퀴즈 생성
 *
 * 예시:
 * POST /generate-daily-quiz
 * { "mode": "all" }
 * { "mode": "single", "index": 0 }
 * { "mode": "batch", "count": 5 }
 */
Deno.serve(async (req: Request) => {
    let mode = 'daily';
    try {
        // 서버 간 호출 전용: 브라우저 CORS 는 허용하지 않는다.
        if (req.method === 'OPTIONS') {
            return new Response(null, { status: 405 });
        }

        // 호출자 인증: anon key 는 공개 값이므로 별도의 공유 시크릿으로 보호한다.
        const expectedSecret = Deno.env.get('QUIZ_AUTOMATION_SECRET');
        if (!expectedSecret) {
            console.error('QUIZ_AUTOMATION_SECRET 환경 변수가 설정되지 않았습니다.');
            return new Response(JSON.stringify({ success: false, error: 'Not configured' }), {
                headers: { 'Content-Type': 'application/json' },
                status: 503,
            });
        }
        const providedSecret = req.headers.get('x-automation-secret') ?? '';
        if (!safeEqual(providedSecret, expectedSecret)) {
            return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), {
                headers: { 'Content-Type': 'application/json' },
                status: 401,
            });
        }

        // 요청 본문 파싱
        let templateIndex: number | undefined;
        let batchCount: number | undefined;

        if (req.method === 'POST') {
            try {
                const body = await req.json();
                mode = body.mode || 'daily';
                templateIndex = body.index;
                batchCount = body.count;
            } catch {
                // 본문이 없거나 파싱 실패 시 기본값 사용
            }
        }

        // Supabase 클라이언트 생성
        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

        if (!supabaseUrl || !supabaseKey) {
            throw new Error('Supabase 환경 변수가 설정되지 않았습니다.');
        }

        const supabase = createClient(supabaseUrl, supabaseKey);

        // 생성 주체는 admin role 사용자로 고정
        const systemUserId = await getAdminUserId(supabase);
        const today = new Date();
        const results: { quiz_id: string; title: string; questions_count: number }[] = [];

        switch (mode) {
            case 'all': {
                // 모든 템플릿으로 퀴즈 생성
                for (let i = 0; i < quizTemplates.length; i++) {
                    const template = quizTemplates[i];
                    const result = await createQuizFromTemplate(
                        supabase,
                        template,
                        systemUserId,
                        `${formatKoreanDate(today)} #${i + 1}`,
                    );
                    results.push(result);
                }
                break;
            }

            case 'single': {
                // 특정 인덱스의 템플릿으로 퀴즈 생성
                const idx = templateIndex ?? 0;
                if (idx < 0 || idx >= quizTemplates.length) {
                    throw new Error(
                        `잘못된 인덱스입니다. 0-${quizTemplates.length - 1} 범위 내에서 지정해주세요.`,
                    );
                }
                const template = quizTemplates[idx];
                const result = await createQuizFromTemplate(supabase, template, systemUserId);
                results.push(result);
                break;
            }

            case 'batch': {
                // 지정한 개수만큼 순차적으로 퀴즈 생성
                const count = Math.min(batchCount ?? 3, quizTemplates.length);
                for (let i = 0; i < count; i++) {
                    const template = quizTemplates[i];
                    const result = await createQuizFromTemplate(
                        supabase,
                        template,
                        systemUserId,
                        `${formatKoreanDate(today)} #${i + 1}`,
                    );
                    results.push(result);
                }
                break;
            }

            case 'daily':
            default: {
                // 매시간 한국 날짜/시간 기준으로 학년별/과목별 AI 퀴즈를 새로 생성
                const dateLabel = formatKoreanDate(today);
                const specs = selectDailyAiSpecs(today);

                // 1단계: 전부 생성 (DB 쓰기 없음). 하나라도 실패하면 아무것도 저장하지 않는다.
                const templates = await generateAllTemplates(specs, dateLabel);

                // 2단계: 저장. 중간에 실패하면 이미 저장한 퀴즈를 모두 되돌린다.
                try {
                    for (let i = 0; i < templates.length; i++) {
                        const result = await createQuizFromTemplate(
                            supabase,
                            templates[i],
                            systemUserId,
                            `${dateLabel} AI #${i + 1}`,
                        );
                        results.push(result);
                    }
                } catch (saveError) {
                    await deleteQuizzes(
                        supabase,
                        results.map((result) => result.quiz_id),
                    );
                    throw saveError;
                }
                break;
            }
        }

        return new Response(
            JSON.stringify({
                success: true,
                mode,
                total_created: results.length,
                quizzes: results,
                message:
                    results.length === 1
                        ? '퀴즈가 성공적으로 생성되었습니다!'
                        : `${results.length}개의 퀴즈가 성공적으로 생성되었습니다!`,
            }),
            {
                headers: { 'Content-Type': 'application/json' },
                status: 200,
            },
        );
    } catch (error) {
        console.error(
            '퀴즈 생성 오류:',
            error instanceof Error ? maskSensitiveProviderText(error.message) : error,
        );
        const errorMessage =
            error instanceof Error
                ? maskSensitiveProviderText(error.message)
                : '알 수 없는 오류가 발생했습니다.';
        await notifyFailure(mode, errorMessage);
        return new Response(
            JSON.stringify({
                success: false,
                error: errorMessage,
            }),
            {
                headers: { 'Content-Type': 'application/json' },
                status: 500,
            },
        );
    }
});
